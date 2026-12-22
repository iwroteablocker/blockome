/** A setting as a whole-row switch, with a line that says what it does. */

export function SwitchRow(props: {
  title: string;
  detail: string;
  isOn: boolean;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      class="bo-switch-row"
      role="switch"
      aria-checked={props.isOn}
      aria-label={props.title}
      onClick={props.onPress}
    >
      <span class="bo-row-text">
        <b>{props.title}</b>
        <small>{props.detail}</small>
      </span>
      <i />
    </button>
  );
}
