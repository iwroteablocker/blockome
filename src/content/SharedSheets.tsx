/** The sheets that belong to no list and no album on screen, so every screen can open them. */

import { BackupSheet } from "./library/BackupSheet";
import { KeptSheet } from "./library/KeptSheet";
import { ImportSheet } from "./next-up/ImportSheet";
import { NextUpSheet } from "./next-up/NextUpSheet";
import type { Shell } from "./shell";

export function SharedSheets({ shell }: { shell: Shell }) {
  switch (shell.sheet?.type) {
    case "queue":
      // Over the reel it also offers the album on screen, so `ReelSheets` draws it there.
      return shell.albumId === null ? (
        <NextUpSheet shell={shell} startTab={shell.sheet.tab} />
      ) : null;
    case "import":
      return <ImportSheet shell={shell} />;
    case "backup":
      return <BackupSheet shell={shell} />;
    case "kept":
      return <KeptSheet shell={shell} albumId={shell.sheet.albumId} />;
  }
  return null;
}
