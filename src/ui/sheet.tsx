/** Bottom sheet: grab handle, title row, optional toolbar, scrolling body, pinned footer. */
import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { IconButton } from "./primitives";

const dismissDistance = 96;
const dismissVelocity = 0.6;
const dragSlop = 10;

/** `tall` over a grid, `half` over the reel. On a sideways phone both dock to the right. */
export function Sheet(props: {
  title: string;
  onClose: () => void;
  size?: "half" | "tall";
  lead?: ComponentChildren;
  action?: ComponentChildren;
  toolbar?: ComponentChildren;
  footer?: ComponentChildren;
  children: ComponentChildren;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<{ startY: number; startedAt: number } | null>(null);
  const wasPressed = useRef(false);

  useEffect(() => panel.current?.focus({ preventScroll: true }), []);

  const close = () => {
    const element = panel.current;
    if (!element || matchMedia("(prefers-reduced-motion: reduce)").matches) return props.onClose();
    const exit = element.animate([{ opacity: 0, transform: "translateY(60%)" }], {
      duration: 180,
      easing: "ease-in",
      fill: "forwards",
    });
    exit.onfinish = props.onClose;
  };
  /**
   * Lifting the finger that held a card open can click whatever the sheet put under it. A click
   * counts only after a press that began in the sheet; keyboards send clicks without a `detail`.
   */
  const onClickCapture = (event: MouseEvent) => {
    if (wasPressed.current || event.detail === 0) return;
    event.stopPropagation();
    event.preventDefault();
  };
  const onPointerDown = (event: PointerEvent) => {
    if ((event.target as Element).closest("button")) return;
    drag.current = { startY: event.clientY, startedAt: event.timeStamp };
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent) => {
    if (!drag.current || !panel.current) return;
    panel.current.style.transform = `translateY(${Math.max(0, event.clientY - drag.current.startY)}px)`;
  };
  const onPointerEnd = (event: PointerEvent) => {
    if (!drag.current || !panel.current) return;
    const distance = event.clientY - drag.current.startY;
    const velocity = distance / Math.max(1, event.timeStamp - drag.current.startedAt);
    drag.current = null;
    if (distance > dismissDistance || (distance > dragSlop && velocity > dismissVelocity))
      return close();
    panel.current.style.transform = "";
  };

  return (
    <div
      class="bo-sheet-layer"
      onKeyDown={(event) => event.key === "Escape" && close()}
      onPointerDownCapture={() => (wasPressed.current = true)}
      onClickCapture={onClickCapture}
    >
      <button
        type="button"
        class="bo-backdrop"
        aria-label={`Close ${props.title}`}
        tabIndex={-1}
        onClick={close}
      />
      <div
        ref={panel}
        class={`bo-sheet is-${props.size ?? "tall"}`}
        role="dialog"
        aria-label={props.title}
        tabIndex={-1}
      >
        <div
          class="bo-sheet-grab"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
        >
          <i />
          <div class="bo-sheet-title">
            {props.lead}
            <h2>{props.title}</h2>
            {props.action}
            <IconButton icon="close" label={`Close ${props.title}`} onPress={close} />
          </div>
        </div>
        {props.toolbar && <div class="bo-sheet-toolbar">{props.toolbar}</div>}
        <div class="bo-sheet-body">{props.children}</div>
        {props.footer && <footer class="bo-sheet-footer">{props.footer}</footer>}
      </div>
    </div>
  );
}
