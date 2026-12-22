/** Rows in the user's own order: drag the grip, press an arrow key on it, or send one to the top. */

import type { ComponentChildren, TargetedPointerEvent } from "preact";
import { useRef, useState } from "preact/hooks";
import { Icon } from "../../ui/icon";
import { IconButton } from "../../ui/primitives";

/** Dragging this close to the edge of the sheet scrolls it. */
const EDGE_PX = 40;
const EDGE_STEP_PX = 8;

type Drag = { from: number; to: number; offset: number };
type Row = { key: string; name: string; isPassedOver?: boolean; content: ComponentChildren };

function moved(keys: readonly string[], from: number, to: number): string[] {
  const next = keys.filter((_, index) => index !== from);
  next.splice(to, 0, keys[from] as string);
  return next;
}

/** All rows are equally tall, so a distance is a number of places. */
export function SortableRows(props: {
  rows: readonly Row[];
  onOrder: (keys: string[]) => void;
  onRemove: (key: string) => void;
}) {
  const { rows, onOrder, onRemove } = props;
  const [drag, setDrag] = useState<Drag | null>(null);
  const start = useRef({ y: 0, scrollTop: 0, rowHeight: 1 });
  const last = rows.length - 1;
  const move = (from: number, to: number) => {
    const target = Math.min(last, Math.max(0, to));
    if (target !== from)
      onOrder(
        moved(
          rows.map(({ key }) => key),
          from,
          target,
        ),
      );
  };

  const onPointerDown = (event: TargetedPointerEvent<HTMLElement>, from: number) => {
    if (event.button !== 0) return;
    const grip = event.currentTarget;
    grip.setPointerCapture(event.pointerId);
    start.current = {
      y: event.clientY,
      scrollTop: grip.closest(".bo-sheet-body")?.scrollTop ?? 0,
      rowHeight: grip.closest("li")?.offsetHeight || 1,
    };
    setDrag({ from, to: from, offset: 0 });
  };
  const onPointerMove = (event: TargetedPointerEvent<HTMLElement>) => {
    const body = event.currentTarget.closest(".bo-sheet-body");
    if (!drag || !body) return;
    const { top, bottom } = body.getBoundingClientRect();
    if (event.clientY > bottom - EDGE_PX) body.scrollTop += EDGE_STEP_PX;
    if (event.clientY < top + EDGE_PX) body.scrollTop -= EDGE_STEP_PX;
    const { y, scrollTop, rowHeight } = start.current;
    const offset = event.clientY - y + body.scrollTop - scrollTop;
    const to = Math.min(last, Math.max(0, drag.from + Math.round(offset / rowHeight)));
    setDrag({ from: drag.from, to, offset });
  };
  const onPointerUp = () => {
    if (drag) move(drag.from, drag.to);
    setDrag(null);
  };

  /** The rows between the old and the new place make room for the one in hand. */
  const shiftOf = (index: number): number => {
    if (!drag) return 0;
    const { from, to, offset } = drag;
    if (index === from) return offset;
    if (index > from && index <= to) return -start.current.rowHeight;
    return index < from && index >= to ? start.current.rowHeight : 0;
  };

  return (
    <ol class={`bo-queue${drag ? " is-dragging" : ""}`}>
      {rows.map(({ key, name, isPassedOver, content }, index) => (
        <li
          key={key}
          class={drag?.from === index ? "is-lifted" : ""}
          style={drag ? { transform: `translateY(${shiftOf(index)}px)` } : {}}
        >
          <div class={`bo-queue-row${isPassedOver ? " is-skipped" : ""}`}>
            {content}
            {index > 0 && (
              <IconButton
                icon="toTop"
                size={19}
                label={`Move ${name} to the top`}
                onPress={() => move(index, 0)}
              />
            )}
            <IconButton
              icon="close"
              size={18}
              label={`Remove ${name}`}
              onPress={() => onRemove(key)}
            />
            <button
              type="button"
              class="bo-grip"
              aria-label={`Reorder ${name}`}
              onPointerDown={(event) => onPointerDown(event, index)}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={() => setDrag(null)}
              onKeyDown={(event) => {
                const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
                if (by === undefined) return;
                event.preventDefault();
                move(index, index + by);
              }}
            >
              <Icon name="grip" size={20} />
            </button>
          </div>
        </li>
      ))}
    </ol>
  );
}
