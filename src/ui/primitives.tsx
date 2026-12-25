/** Every visible control in the shell is built from these. They read tokens only and hold no app state. */
import type { ComponentChildren } from "preact";
import { Icon, type IconName } from "./icon";

type Press = { onPress: () => void };

const FILLED_WHEN_ON: ReadonlySet<IconName> = new Set(["heart", "star", "bookmark"]);

/** 44 px square target. `onMedia` adds the glass surface. */
export function IconButton(
  props: Press & {
    icon: IconName;
    label: string;
    isActive?: boolean;
    onMedia?: boolean;
    size?: number;
  },
) {
  return (
    <button
      type="button"
      class={`bo-icon-button${props.onMedia ? " on-media" : ""}`}
      aria-label={props.label}
      aria-pressed={props.isActive}
      onClick={props.onPress}
    >
      <Icon name={props.icon} size={props.size ?? 22} isFilled={props.isActive} />
    </button>
  );
}

/** One primary per surface; everything else is quiet or danger. */
export function Button(
  props: Press & {
    children: ComponentChildren;
    tone?: "primary" | "quiet" | "danger";
    icon?: IconName;
    isDisabled?: boolean;
  },
) {
  return (
    <button
      type="button"
      class={`bo-button is-${props.tone ?? "quiet"}`}
      disabled={props.isDisabled}
      onClick={props.onPress}
    >
      {props.icon && <Icon name={props.icon} size={18} isFilled={props.icon === "play"} />}
      <span>{props.children}</span>
    </button>
  );
}

/** Inline text action, such as "New" or "Queue all" in a section header. */
export function TextButton(props: Press & { children: ComponentChildren; label?: string }) {
  return (
    <button type="button" class="bo-text-button" aria-label={props.label} onClick={props.onPress}>
      {props.children}
    </button>
  );
}

/** Two-line toggle whose second line says what it does. Used in pairs: Like and Repost, Queue and Star. */
export function ToggleTile(
  props: Press & { icon: IconName; title: string; detail: string; isOn: boolean },
) {
  return (
    <button type="button" class="bo-toggle-tile" aria-pressed={props.isOn} onClick={props.onPress}>
      <Icon name={props.icon} size={22} isFilled={props.isOn && FILLED_WHEN_ON.has(props.icon)} />
      <span>
        <b>{props.title}</b>
        <small>{props.detail}</small>
      </span>
    </button>
  );
}

/** Filter, tag and toggle pill: 34 px drawn, 44 px touchable. `isSolid` fills it while on. */
export function Chip(
  props: Press & {
    children: ComponentChildren;
    isOn?: boolean;
    isSolid?: boolean;
    icon?: IconName;
    label?: string;
  },
) {
  return (
    <button
      type="button"
      class={`bo-chip${props.isSolid ? " is-solid" : ""}`}
      aria-pressed={props.isOn ?? false}
      aria-label={props.label}
      onClick={props.onPress}
    >
      <span>
        {props.icon && (
          <Icon name={props.icon} size={15} isFilled={props.icon === "star" && props.isOn} />
        )}
        {props.children}
      </span>
    </button>
  );
}

const RULE_VERBS = {
  block: { on: "Unblock", off: "Block", icon: "block" },
  highlight: { on: "Stop highlighting", off: "Highlight", icon: "highlight" },
} as const satisfies Record<string, { on: string; off: string; icon: IconName }>;

/** One title word, creator, tag or rule. A tap adds the rule, another takes it away. */
export function RuleChip(
  props: Press & {
    kind: keyof typeof RULE_VERBS;
    text: string;
    /** Small print, such as how many albums on screen it covers; `reach` says it in words. */
    detail?: number | string;
    reach?: string;
    isOn: boolean;
  },
) {
  const { on, off, icon } = RULE_VERBS[props.kind];
  return (
    <button
      type="button"
      class={`bo-rule-chip is-${props.kind}`}
      aria-pressed={props.isOn}
      aria-label={`${props.isOn ? on : off} ${props.text}${props.reach ? `, ${props.reach}` : ""}`}
      onClick={props.onPress}
    >
      <span>
        <Icon name={props.isOn ? "close" : icon} size={14} />
        <b>{props.text}</b>
        {props.detail !== undefined && <small>{props.detail}</small>}
      </span>
    </button>
  );
}

/**
 * How many albums the rules hide in the list on screen, and the way into Rules. `isOff` says the
 * page shows them all the same, which stays in sight when the filters have scrolled away.
 */
export function FilterPill(props: Press & { hiddenCount: number; isOff: boolean }) {
  const hidden = props.hiddenCount > 0 ? `${props.hiddenCount} hidden · Rules` : "Rules";
  return (
    <button
      type="button"
      class={`bo-filter-pill${props.isOff ? " is-off" : ""}`}
      aria-label={
        props.isOff ? "Rules, off on this page" : `Rules, ${props.hiddenCount} albums hidden here`
      }
      onClick={props.onPress}
    >
      <span>
        <Icon name="shield" size={15} />
        {props.isOff ? "Rules off" : hidden}
      </span>
    </button>
  );
}

/** Two or three mutually exclusive views of one list. */
export function Segmented<Value extends string>(props: {
  label: string;
  value: Value;
  options: ReadonlyArray<{ value: Value; label: string; count?: number }>;
  onChange: (value: Value) => void;
}) {
  return (
    <div class="bo-segmented" role="group" aria-label={props.label}>
      {props.options.map((option) => (
        <button
          type="button"
          key={option.value}
          aria-pressed={option.value === props.value}
          onClick={() => props.onChange(option.value)}
        >
          <span>
            {option.label}
            {option.count !== undefined && <small>{option.count}</small>}
          </span>
        </button>
      ))}
    </div>
  );
}

/**
 * A creator with both follow-ups: the pill queues the profile once, the star keeps it for good.
 * `avatar` is `null` where no page on screen shows one.
 */
export function PersonRow(props: {
  name: string;
  avatar: string | null;
  /** Left out where what follows the row says it. */
  detail?: string | undefined;
  isQueued: boolean;
  isStarred: boolean;
  onOpen: () => void;
  onQueue: () => void;
  onStar: () => void;
}) {
  return (
    <div class="bo-person">
      <button type="button" class="bo-person-open" onClick={props.onOpen}>
        {props.avatar === null ? (
          <span class="bo-thumb is-small is-round is-icon">
            <Icon name="people" size={18} />
          </span>
        ) : (
          <img src={props.avatar} alt="" />
        )}
        <span class="bo-row-text">
          <b>{props.name}</b>
          {props.detail && <small>{props.detail}</small>}
        </span>
      </button>
      <Chip
        icon={props.isQueued ? "check" : "queueAdd"}
        isOn={props.isQueued}
        label={
          props.isQueued ? `Remove ${props.name} from Next Up` : `Queue ${props.name} in Next Up`
        }
        onPress={props.onQueue}
      >
        {props.isQueued ? "Queued" : "Next Up"}
      </Chip>
      <IconButton
        icon="star"
        label={props.isStarred ? `Unstar ${props.name}` : `Star ${props.name} in Library`}
        isActive={props.isStarred}
        onPress={props.onStar}
      />
    </div>
  );
}

export type SyncState = "synced" | "syncing" | "waiting" | "device" | "preserved";

const syncLabels: Record<SyncState, { icon: IconName; text: string }> = {
  synced: { icon: "synced", text: "Synced + backed up locally" },
  syncing: { icon: "synced", text: "Saved locally · syncing" },
  waiting: { icon: "offline", text: "Saved locally · offline" },
  device: { icon: "phone", text: "Only on this phone" },
  preserved: { icon: "archive", text: "Preserved · deleted on Erome" },
};

/** Where a save lives. One quiet line; only what needs attention takes the accent. */
export function SyncBadge({ state }: { state: SyncState }) {
  const { icon, text } = syncLabels[state];
  return (
    <span class={`bo-sync is-${state}`}>
      <Icon name={icon} size={14} />
      <span>{text}</span>
    </span>
  );
}

/** Whole-row checkbox for one collection. The check moves at once; `sync` reports Erome's side. */
export function CheckRow(
  props: Press & {
    cover?: string;
    title: string;
    count: number;
    isChecked: boolean;
    sync: SyncState;
  },
) {
  return (
    <button
      type="button"
      class="bo-check-row"
      role="checkbox"
      aria-checked={props.isChecked}
      onClick={props.onPress}
    >
      <span class="bo-thumb">{props.cover && <img src={props.cover} alt="" />}</span>
      <span class="bo-row-text">
        <b>
          {props.title} <i>{props.count}</i>
        </b>
        <SyncBadge state={props.sync} />
      </span>
      <span class="bo-check">{props.isChecked && <Icon name="check" size={16} />}</span>
    </button>
  );
}

/** Reel control: 52 px target with an icon and a one-word label. */
export function RailButton(
  props: Press & {
    label: string;
    name: string;
    children: ComponentChildren;
    isActive?: boolean;
  },
) {
  return (
    <button
      type="button"
      class="bo-rail-button"
      aria-label={props.name}
      aria-pressed={props.isActive}
      onClick={props.onPress}
    >
      <span class="bo-rail-icon">{props.children}</span>
      <small>{props.label}</small>
    </button>
  );
}

/** Group heading inside sheets and the library. */
export function SectionHeader(props: {
  title: string;
  icon?: IconName;
  detail?: string;
  children?: ComponentChildren;
}) {
  return (
    <header class="bo-section-header">
      {props.icon && <Icon name={props.icon} size={16} />}
      <h3>{props.title}</h3>
      {props.detail && <small>{props.detail}</small>}
      <span class="bo-section-action">{props.children}</span>
    </header>
  );
}

/** One line of confirmation with one action. Sits above the nav, the reel controls and any sheet. */
export function Snackbar(props: { message: string; action?: string; onAction?: () => void }) {
  return (
    <div class="bo-snackbar" role="status">
      <span>{props.message}</span>
      {props.action && (
        <button type="button" onClick={props.onAction}>
          {props.action}
        </button>
      )}
    </div>
  );
}

/** Empty list: one sentence and the one action that fixes it. */
export function EmptyState(props: { title: string; detail: string; children?: ComponentChildren }) {
  return (
    <div class="bo-empty">
      <h3>{props.title}</h3>
      <p>{props.detail}</p>
      {props.children}
    </div>
  );
}
