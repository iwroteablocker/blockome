/** The shell over an album's own page: the reel, starting with what the page already holds. */

import type { HostMode } from "./shell-host";
import { ShellFrame } from "./ShellFrame";
import { ShellReel } from "./ShellReel";
import { useDocumentAlbum } from "./use-album";

export function AlbumScreen(props: { albumId: string; setHostMode: (mode: HostMode) => void }) {
  const { load, failure, read } = useDocumentAlbum(props.albumId);
  const readAgain = () => void read();
  return (
    <ShellFrame
      documentAlbum={props.albumId}
      failure={failure}
      onRetry={readAgain}
      setHostMode={props.setHostMode}
    >
      {(shell) =>
        shell.albumId !== null && (
          <ShellReel
            shell={shell}
            albumId={shell.albumId}
            views={[]}
            albums={null}
            own={{ albumId: props.albumId, load, retry: readAgain }}
          />
        )
      }
    </ShellFrame>
  );
}
