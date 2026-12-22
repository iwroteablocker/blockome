/** Content script entry, run before Erome's page paints. */

import { render } from "preact";
import { censorNativePage } from "../dev/censor-native";
import { parseAlbumPage } from "../erome/album-page";
import { parseEromeRoute } from "../erome/routes";
import type { EromeRoute } from "../erome/routes";
import { reportTabLoaded } from "../platform/messages";
import { recordAlbumVisit } from "./album-visit";
import { AlbumScreen } from "./AlbumScreen";
import { documentParsed } from "./document-parsed";
import { ListScreen } from "./ListScreen";
import { rawChoice } from "./tab-choice";
import { createShellHost } from "./shell-host";

function mountShell(route: EromeRoute): void {
  const host = createShellHost();
  host.setMode(rawChoice.isMade() ? "overlay" : "cover");
  render(
    route.kind === "album" ? (
      <AlbumScreen albumId={route.id} setHostMode={host.setMode} />
    ) : (
      <ListScreen route={route} setHostMode={host.setMode} />
    ),
    host.root,
  );
}

/** The opt-in catch may close this tab, so an album it took is not marked opened. */
async function visitPage(albumId: string | null): Promise<void> {
  await documentParsed();
  const isCaught = await reportTabLoaded(location.href);
  if (albumId === null || isCaught) return;
  const result = parseAlbumPage(document, albumId, location.href);
  if (result.ok) await recordAlbumVisit(result.album);
}

const route = document.contentType === "text/html" ? parseEromeRoute(location.href) : null;

if (__DEV__) censorNativePage();
if (route) mountShell(route);
if (route?.kind === "album" || route?.kind === "profile") {
  visitPage(route.kind === "album" ? route.id : null).catch((error: unknown) => {
    console.warn("block-ome: this visit was not recorded", error);
  });
}
