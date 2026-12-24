/**
 * Dev builds only: watches what Erome's own page sends, from a content script and without a new
 * permission. The page's XMLHttpRequest, fetch and forms are observed; each call goes
 * through unchanged, and a fault in the watching never reaches the page.
 */

/** What was sent: text as it stood, the field names of a form, or bytes. */
export type SentBody = string | { names: string[] } | { binary: true } | null;
export type Observed = {
  method: string;
  url: string;
  body: SentBody;
  /** `null` for a form that leaves the page. */
  answer: { status: number; text: string } | null;
};
type Report = (observed: Observed) => void;
type Call = Omit<Observed, "answer">;
/** The page's own globals, behind Firefox's Xray view. */
type PageWindow = {
  XMLHttpRequest: typeof XMLHttpRequest;
  HTMLFormElement: typeof HTMLFormElement;
  fetch: typeof fetch;
  JSON: JSON;
};

/** Firefox: makes a content-script function callable by the page. */
declare const exportFunction: <T>(fn: T, scope: object, options?: { defineAs: string }) => T;

function safely(work: () => void): void {
  try {
    work();
  } catch (error) {
    console.warn("block-ome: a request was not recorded", error);
  }
}

function fieldNames(form: FormData | URLSearchParams): string[] {
  const names: string[] = [];
  form.forEach((_value, name) => names.push(name));
  return names;
}

function sentBody(body: unknown): SentBody {
  if (body === null || body === undefined) return null;
  if (typeof body === "string") return body;
  const kind = Object.prototype.toString.call(body);
  const isForm = kind === "[object FormData]" || kind === "[object URLSearchParams]";
  return isForm ? { names: fieldNames(body as FormData) } : { binary: true };
}

/**
 * A JSON answer is built for whoever asks for it first, and one built for a content script is
 * closed to the page. So it is read through the page's own view of the request.
 */
function xhrText(xhr: XMLHttpRequest, page: PageWindow): string {
  if (xhr.responseType === "" || xhr.responseType === "text") return xhr.responseText;
  if (xhr.responseType !== "json") return "";
  const own = (xhr as unknown as { wrappedJSObject: XMLHttpRequest }).wrappedJSObject;
  return page.JSON.stringify(own.response) ?? "";
}

function watchXhr(page: PageWindow, report: Report): void {
  const prototype = page.XMLHttpRequest.prototype;
  const { open, send } = prototype;
  const calls = new WeakMap<XMLHttpRequest, Call>();
  const watched = new WeakSet<XMLHttpRequest>();
  const onState = (xhr: XMLHttpRequest) => () => {
    const call = calls.get(xhr);
    if (!call || xhr.readyState !== XMLHttpRequest.DONE) return;
    calls.delete(xhr);
    safely(() => report({ ...call, answer: { status: xhr.status, text: xhrText(xhr, page) } }));
  };
  exportFunction(
    function (this: XMLHttpRequest, ...args: unknown[]) {
      safely(() => {
        calls.set(this, {
          method: String(args[0]).toUpperCase(),
          url: String(args[1]),
          body: null,
        });
        // Registered before the page's own handlers, which may leave the page.
        if (!watched.has(this)) this.addEventListener("readystatechange", onState(this));
        watched.add(this);
      });
      return Reflect.apply(open, this, args);
    },
    prototype,
    { defineAs: "open" },
  );
  exportFunction(
    function (this: XMLHttpRequest, ...args: unknown[]) {
      safely(() => {
        const call = calls.get(this);
        if (call) call.body = sentBody(args[0]);
      });
      return Reflect.apply(send, this, args);
    },
    prototype,
    { defineAs: "send" },
  );
}

function fetchCall(input: unknown, init: RequestInit | undefined): Call {
  const request =
    typeof input === "object" && input && "method" in input ? (input as Request) : null;
  const method = String(init?.method ?? request?.method ?? "GET").toUpperCase();
  return { method, url: request ? request.url : String(input), body: sentBody(init?.body) };
}

function watchFetch(page: PageWindow, report: Report): void {
  const native = page.fetch;
  const follow = (call: Call, answer: Promise<Response>) => {
    const answered = (response: Response) =>
      safely(() => {
        response
          .clone()
          .text()
          .then((text) => report({ ...call, answer: { status: response.status, text } }))
          .catch((error: unknown) => console.warn("block-ome: an answer was not read", error));
      });
    const failed = () => safely(() => report({ ...call, answer: { status: 0, text: "" } }));
    void answer.then(exportFunction(answered, page), exportFunction(failed, page));
  };
  exportFunction(
    function (...args: unknown[]) {
      const answer = Reflect.apply(native, page, args) as Promise<Response>;
      safely(() => follow(fetchCall(args[0], args[1] as RequestInit | undefined), answer));
      return answer;
    },
    page,
    { defineAs: "fetch" },
  );
}

/** What a form would send. Attributes, because a field can shadow `form.action` and the like. */
export function formCall(form: HTMLFormElement): Call {
  return {
    method: (form.getAttribute("method") ?? "GET").toUpperCase(),
    url: form.getAttribute("action") || location.href,
    body: { names: fieldNames(new FormData(form)) },
  };
}

/** `form.submit()`, which Laravel pages call from a link, raises no `submit` event. */
function watchSubmitCalls(page: PageWindow, report: Report): void {
  const prototype = page.HTMLFormElement.prototype;
  const { submit } = prototype;
  exportFunction(
    function (this: HTMLFormElement) {
      safely(() => report({ ...formCall(this), answer: null }));
      return Reflect.apply(submit, this, []);
    },
    prototype,
    { defineAs: "submit" },
  );
}

/** Must run at `document_start`, before Erome's scripts take hold of these. */
export function watchRequests(report: Report): void {
  const page = (window as unknown as { wrappedJSObject: PageWindow }).wrappedJSObject;
  safely(() => watchXhr(page, report));
  safely(() => watchFetch(page, report));
  safely(() => watchSubmitCalls(page, report));
  // On the window, after the page's own handlers: a submission they stop never leaves.
  window.addEventListener("submit", (event) => {
    if (event.defaultPrevented) return;
    safely(() => report({ ...formCall(event.target as HTMLFormElement), answer: null }));
  });
}
