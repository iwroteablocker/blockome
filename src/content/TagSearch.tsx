/** An album's tags as chips that each search Erome. */

import { Chip, SectionHeader } from "../ui/primitives";
import type { Shell } from "./shell";

export function TagSearch({ shell, tags }: { shell: Shell; tags: readonly string[] }) {
  if (tags.length === 0) return null;
  return (
    <section aria-label="Tags">
      <SectionHeader title="Tags" icon="tag" detail="Tap one to search Erome" />
      <div class="bo-chip-wrap">
        {tags.map((tag) => (
          <Chip key={tag} onPress={() => shell.goTo({ kind: "search", query: tag, sort: "best" })}>
            {shell.labels.word(tag)}
          </Chip>
        ))}
      </div>
    </section>
  );
}
