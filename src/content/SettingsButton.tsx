/** The way from Erome's pages to the add-on's own settings page, which opens in a new tab. */

import { openAdmin } from "../platform/messages";
import { IconButton } from "../ui/primitives";

export function SettingsButton() {
  return (
    <IconButton
      icon="settings"
      size={20}
      label="Settings"
      onPress={() => void openAdmin("settings")}
    />
  );
}
