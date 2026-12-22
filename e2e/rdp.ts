/**
 * Minimal client for Firefox's remote debugging protocol: install a temporary add-on, evaluate
 * code in its background page or in the browser window. Playwright's Firefox can do none of it.
 */

import { connect } from "node:net";
import type { Socket } from "node:net";

type Packet = Record<string, unknown> & { from: string; type?: string; error?: string };
type Waiter = { match: (packet: Packet) => boolean; resolve: (packet: Packet) => void };

const CONNECT_DEADLINE_MS = 15_000;
const EVENT_DEADLINE_MS = 15_000;

export class RdpClient {
  private buffer = Buffer.alloc(0);
  private readonly replies = new Map<string, ((packet: Packet) => void)[]>();
  private readonly waiters = new Set<Waiter>();
  private addonsActor = "";
  private evalQueue: Promise<unknown> = Promise.resolve();
  private readonly watchedDescriptors = new Map<string, string>();
  private readonly backgrounds = new Map<string, string>();
  private browserConsole = "";

  private constructor(private readonly socket: Socket) {
    socket.on("data", (chunk: Buffer) => this.receive(chunk));
  }

  /** Connects once Firefox's debugger server accepts, retrying while it starts. */
  static async connect(port: number): Promise<RdpClient> {
    const deadline = Date.now() + CONNECT_DEADLINE_MS;
    for (;;) {
      try {
        const socket = await new Promise<Socket>((resolve, reject) => {
          const attempt = connect(port, "127.0.0.1", () => resolve(attempt));
          attempt.once("error", reject);
        });
        const client = new RdpClient(socket);
        await client.nextReply("root");
        return client;
      } catch (error) {
        if (Date.now() > deadline) throw error;
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    }
  }

  close(): void {
    this.socket.destroy();
  }

  /** Lengths in the `length:json` framing count bytes, not characters. */
  private receive(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      const colon = this.buffer.indexOf(0x3a);
      if (colon < 0) return;
      const length = Number(this.buffer.subarray(0, colon).toString());
      if (this.buffer.length < colon + 1 + length) return;
      const packet = JSON.parse(
        this.buffer.subarray(colon + 1, colon + 1 + length).toString("utf8"),
      ) as Packet;
      this.buffer = this.buffer.subarray(colon + 1 + length);
      this.dispatch(packet);
    }
  }

  /** Packets with a `type` are events; everything else answers the actor's oldest request. */
  private dispatch(packet: Packet): void {
    if (packet.type && !packet.error) {
      this.trackTarget(packet);
      for (const waiter of this.waiters) {
        if (waiter.match(packet)) {
          this.waiters.delete(waiter);
          waiter.resolve(packet);
        }
      }
      return;
    }
    this.replies.get(packet.from)?.shift()?.(packet);
  }

  private nextReply(actor: string): Promise<Packet> {
    return new Promise((resolve) => {
      const queue = this.replies.get(actor) ?? [];
      queue.push(resolve);
      this.replies.set(actor, queue);
    });
  }

  private async request(
    to: string,
    type: string,
    extra: Record<string, unknown> = {},
  ): Promise<Packet> {
    const reply = this.nextReply(to);
    const json = JSON.stringify({ to, type, ...extra });
    this.socket.write(`${Buffer.byteLength(json)}:${json}`);
    const packet = await reply;
    if (packet.error)
      throw new Error(`${type} to ${to}: ${packet.error} ${String(packet.message ?? "")}`);
    return packet;
  }

  private waitForEvent(match: (packet: Packet) => boolean, what: string): Promise<Packet> {
    return new Promise((resolve, reject) => {
      const waiter: Waiter = { match, resolve };
      this.waiters.add(waiter);
      setTimeout(() => {
        if (this.waiters.delete(waiter)) reject(new Error(`timed out waiting for ${what}`));
      }, EVENT_DEADLINE_MS);
    });
  }

  /** Installs an unpacked add-on directory as a temporary add-on and returns its ID. */
  async installAddon(path: string): Promise<string> {
    if (!this.addonsActor) {
      this.addonsActor = String((await this.request("root", "getRoot")).addonsActor);
    }
    const reply = await this.request(this.addonsActor, "installTemporaryAddon", {
      addonPath: path,
    });
    return String((reply.addon as { id: string }).id);
  }

  /**
   * Evaluates `expression` (may be a promise) in the add-on's background page and returns
   * its JSON value. Calls run one at a time so target watching never overlaps.
   */
  evalInBackground<T>(addonId: string, expression: string): Promise<T> {
    const run = this.evalQueue.then(async () => {
      const consoleActor = await this.backgroundConsole(addonId);
      return this.evaluate<T>(consoleActor, expression);
    });
    this.evalQueue = run.catch(() => undefined);
    return run;
  }

  /**
   * Evaluates `expression` in the browser window itself, the only place that may synthesise
   * native input. Needs the `devtools.chrome.enabled` preference.
   */
  evalInBrowser<T>(expression: string): Promise<T> {
    const run = this.evalQueue.then(async () => {
      if (!this.browserConsole) {
        const { processDescriptor } = await this.request("root", "getProcess", { id: 0 });
        const { actor } = processDescriptor as { actor: string };
        const target = (await this.request(actor, "getTarget")).process;
        this.browserConsole = (target as { consoleActor: string }).consoleActor;
      }
      return this.evaluate<T>(this.browserConsole, expression);
    });
    this.evalQueue = run.catch(() => undefined);
    return run;
  }

  /**
   * Watches the add-on's targets once per install (a reinstall gets a new descriptor) and
   * remembers its background page's console actor as Firefox announces it.
   */
  private async backgroundConsole(addonId: string): Promise<string> {
    const { addons } = (await this.request("root", "listAddons", {
      iconDataURL: false,
    })) as unknown as {
      addons: { id: string; actor: string }[];
    };
    const descriptor = addons.find((addon) => addon.id === addonId);
    if (!descriptor) throw new Error(`add-on ${addonId} is not installed`);
    if (this.watchedDescriptors.get(addonId) !== descriptor.actor) {
      this.watchedDescriptors.set(addonId, descriptor.actor);
      this.backgrounds.delete(addonId);
      const watcher = String((await this.request(descriptor.actor, "getWatcher")).actor);
      await this.request(watcher, "watchTargets", { targetType: "frame" });
    }
    const known = this.backgrounds.get(addonId);
    if (known) return known;
    await this.waitForEvent(() => this.backgrounds.has(addonId), "the background page target");
    return this.backgrounds.get(addonId) as string;
  }

  private trackTarget(packet: Packet): void {
    const target = packet.target as
      { url?: string; addonId?: string; consoleActor?: string } | undefined;
    if (
      !target?.addonId ||
      !/^moz-extension:.*_generated_background_page\.html$/.test(String(target.url))
    )
      return;
    if (packet.type === "target-available-form" && target.consoleActor) {
      this.backgrounds.set(target.addonId, target.consoleActor);
    } else if (
      packet.type === "target-destroyed-form" &&
      this.backgrounds.get(target.addonId) === target.consoleActor
    ) {
      this.backgrounds.delete(target.addonId);
    }
  }

  private async evaluate<T>(consoleActor: string, expression: string): Promise<T> {
    const text = `(async () => JSON.stringify(await (${expression})) ?? "null")()`;
    // Listening starts before the request: the result can arrive in the same chunk as the reply.
    // Evaluations run one at a time, so the actor's next result is this one's.
    const nextResult = this.waitForEvent(
      (packet) => packet.type === "evaluationResult" && packet.from === consoleActor,
      "an evaluation result",
    );
    await this.request(consoleActor, "evaluateJSAsync", { text, mapped: { await: true } });
    const result = await nextResult;
    if (result.hasException) {
      throw new Error(`background evaluation failed: ${JSON.stringify(result.exceptionMessage)}`);
    }
    return JSON.parse(await this.readString(result.result)) as T;
  }

  /** Long strings arrive as a grip that has to be fetched in full. */
  private async readString(grip: unknown): Promise<string> {
    if (typeof grip === "string") return grip;
    const long = grip as { type?: string; actor: string; length: number };
    if (long.type !== "longString") throw new Error(`unexpected result ${JSON.stringify(grip)}`);
    const reply = await this.request(long.actor, "substring", { start: 0, end: long.length });
    return String(reply.substring);
  }
}
