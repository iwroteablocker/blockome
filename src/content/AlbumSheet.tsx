/** Block / Filter for one album: block or highlight its creator or a title word, and more. */

import { useState } from "preact/hooks";
import { countMatches } from "../domain/classify";
import type { AlbumFacts } from "../domain/classify";
import { rulesOf } from "../domain/ops";
import { createRule, findRules } from "../domain/rules";
import type { RuleInput, RuleKind } from "../domain/rules";
import { tokenizeTitle } from "../domain/tokenize";
import { Icon } from "../ui/icon";
import type { IconName } from "../ui/icon";
import { Button, RuleChip, SectionHeader, Segmented, ToggleTile } from "../ui/primitives";
import { Sheet } from "../ui/sheet";
import { toggleQueuedAlbum, toggleRule } from "./actions";
import { cardDetail, counted } from "./album-view";
import type { AlbumView } from "./album-view";
import { sheetSize } from "./shell";
import type { Shell } from "./shell";

type Props = { shell: Shell; view: AlbumView; albums: readonly AlbumFacts[] };

const RULE_KINDS = [
  { value: "block", label: "Block" },
  { value: "highlight", label: "Highlight" },
] as const satisfies { value: RuleKind; label: string }[];

/** How many albums of this list a rule on the target would cover. */
function reachOf(input: RuleInput, albums: readonly AlbumFacts[]): number {
  const rule = createRule(input, 0);
  return rule ? countMatches(rule, albums) : 0;
}

/** Words and tags leave the sheet open, so several can go in a row. */
function ChipList(
  props: Pick<Props, "shell" | "albums"> & { inputs: { text: string; input: RuleInput }[] },
) {
  const { state, labels, run } = props.shell;
  return (
    <div class="bo-chip-wrap">
      {props.inputs.map(({ text, input }) => {
        const count = reachOf(input, props.albums);
        return (
          <RuleChip
            key={text}
            kind={input.kind}
            text={labels.word(text)}
            detail={count}
            reach={counted(count, "album")}
            isOn={findRules(rulesOf(state), input).length > 0}
            onPress={() => {
              const action = toggleRule(state, input, labels, props.albums);
              if (action) run(action);
            }}
          />
        );
      })}
    </div>
  );
}

const CREATOR_VERBS: Record<RuleKind, { on: string; off: string; icon: IconName }> = {
  block: { on: "Unblock", off: "Block", icon: "block" },
  highlight: { on: "Stop highlighting", off: "Highlight", icon: "highlight" },
};

function CreatorRule(props: Props & { kind: RuleKind; onToggle: (input: RuleInput) => void }) {
  const { shell, kind, view, albums } = props;
  const { state, labels } = shell;
  const { creator, avatar } = view.card;
  const input: RuleInput = { kind, on: "user", user: creator };
  const isOn = findRules(rulesOf(state), input).length > 0;
  const { on, off, icon } = CREATOR_VERBS[kind];
  return (
    <button
      type="button"
      class={`bo-block-creator is-${kind}`}
      aria-pressed={isOn}
      onClick={() => props.onToggle(input)}
    >
      <img src={labels.image(creator.toLowerCase(), avatar)} alt="" />
      <span class="bo-row-text">
        <b>
          {isOn ? on : off} {labels.creator(creator)}
        </b>
        <small>{counted(reachOf(input, albums), "album")} in this list</small>
      </span>
      <Icon name={icon} size={22} />
    </button>
  );
}

/** What of this album a rule can name. Highlights know no tags. */
function RuleTargets({ shell, view, albums }: Props) {
  const [kind, setKind] = useState<RuleKind>("block");
  const { state, labels, run } = shell;
  const { tags } = view.facts;
  const words = tokenizeTitle(view.card.title);
  const verb = kind === "block" ? "Block" : "Highlight";

  /** Blocking the creator settles the matter, so the sheet closes; a highlight may want words. */
  const toggleCreator = (input: RuleInput) => {
    const action = toggleRule(state, input, labels, albums);
    if (kind === "block") shell.closeSheet();
    if (action) run(action);
  };

  return (
    <>
      <div class="bo-rule-kind">
        <Segmented label="Kind of rule" value={kind} options={RULE_KINDS} onChange={setKind} />
      </div>
      {view.card.creator && (
        <CreatorRule
          shell={shell}
          view={view}
          albums={albums}
          kind={kind}
          onToggle={toggleCreator}
        />
      )}
      {words.length > 0 && (
        <>
          <SectionHeader title={`${verb} a title word`} detail="Whole word, any creator" />
          <ChipList
            shell={shell}
            albums={albums}
            inputs={words.map((word) => ({
              text: word,
              input: { kind, on: "word", word, scope: "title" },
            }))}
          />
        </>
      )}
      {kind === "block" && (
        <>
          <SectionHeader title="Block a tag" detail="Where the tags are known" />
          {tags?.length ? (
            <ChipList
              shell={shell}
              albums={albums}
              inputs={tags.map((tag) => ({ text: tag, input: { kind, on: "tag", tag } }))}
            />
          ) : (
            <p class="bo-sheet-note">
              {tags
                ? "This album has no tags."
                : "Erome shows tags only on the album's own page. Open it once and they appear here."}
            </p>
          )}
        </>
      )}
    </>
  );
}

export function AlbumSheet({ shell, view, albums }: Props) {
  const { state, labels, run } = shell;
  const { card } = view;
  const title = labels.title(card.id, card.title);
  const hideThis: RuleInput = {
    kind: "block",
    on: "album",
    albumId: card.id,
    title: card.title,
  };
  const isHidden = findRules(rulesOf(state), hideThis).length > 0;

  const toggleHidden = () => {
    const action = toggleRule(state, hideThis, labels, albums);
    shell.closeSheet();
    if (action) run(action);
  };

  return (
    <Sheet
      title={title}
      size={sheetSize(shell)}
      onClose={shell.closeSheet}
      lead={
        <span class="bo-thumb is-small">
          <img src={labels.image(card.id, card.cover)} alt="" />
        </span>
      }
      footer={
        <>
          <Button icon="shield" onPress={() => shell.openSheet({ type: "rules" })}>
            All rules
          </Button>
          <Button tone="primary" onPress={shell.closeSheet}>
            Done
          </Button>
        </>
      }
    >
      <p class="bo-album-meta">
        {[labels.creator(card.creator), cardDetail(card)].filter(Boolean).join(" · ")}
      </p>
      <div class="bo-tile-pair">
        <ToggleTile
          icon={view.isQueued ? "check" : "queueAdd"}
          title={view.isQueued ? "In Next Up" : "+ Next Up"}
          detail="Watch it soon"
          isOn={view.isQueued}
          onPress={() => run(toggleQueuedAlbum(view))}
        />
        <ToggleTile
          icon="bookmark"
          title={view.isSaved ? "Saved" : "Save"}
          detail="To a collection"
          isOn={view.isSaved}
          onPress={() => shell.openSheet({ type: "save", albumId: card.id })}
        />
        <ToggleTile
          icon="hide"
          title={isHidden ? "Show this album" : "Hide this album"}
          detail="Only this one"
          isOn={isHidden}
          onPress={toggleHidden}
        />
      </div>
      <RuleTargets shell={shell} view={view} albums={albums} />
    </Sheet>
  );
}
