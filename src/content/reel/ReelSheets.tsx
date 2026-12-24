/** The sheets that open over the reel, about the album in it. */

import type { AlbumFacts } from "../../domain/classify";
import type { AlbumPage } from "../../erome/album-page";
import type { AlbumView } from "../album-view";
import { AlbumSheet } from "../AlbumSheet";
import { SaveSheet } from "../library/SaveSheet";
import { NextUpSheet } from "../next-up/NextUpSheet";
import { RulesSheet } from "../rules/RulesSheet";
import type { Shell } from "../shell";
import { ActivitySheet } from "./ActivitySheet";

/**
 * `albums` are what a rule would reach: the list below the reel, or this album alone. `tags` are
 * the uploader's, as Erome searches for them.
 */
export function ReelSheets(props: {
  shell: Shell;
  album: AlbumPage;
  view: AlbumView;
  albums: readonly AlbumFacts[];
  tags: readonly string[];
}) {
  const { shell, album, view, albums, tags } = props;
  switch (shell.sheet?.type) {
    case "album":
      return <AlbumSheet shell={shell} view={view} albums={albums} />;
    case "save":
      return <SaveSheet shell={shell} view={view} />;
    case "rules":
      return <RulesSheet shell={shell} albums={albums} />;
    case "activity":
      return <ActivitySheet shell={shell} album={album} view={view} tags={tags} />;
    case "queue":
      return <NextUpSheet shell={shell} startTab={shell.sheet.tab} current={view} />;
  }
  return null;
}
