import type { Hero, Rank } from "../lib/api";
import type { ModeFilter } from "../lib/profileStats";
import { MIN_SCORED, type NumberId } from "../lib/strengths";
import type { ReadingsState } from "../lib/strengthsData";
import { HeroStrengths } from "./HeroStrengths";
import { NextRank } from "./NextRank";
import { PhaseTable } from "./PhaseTable";
import { SoulsCurve } from "./SoulsCurve";
import { RankSelect, StrengthsPanel, WINDOWS, type WindowSize } from "./StrengthsPanel";
import { StrengthsSummary } from "./StrengthsSummary";
import { Empty, ErrorNote, Panel, Skeleton } from "./ui";

export type StrengthsTab = "summary" | "compare" | "heroes" | "phases" | "next";

/** One question per tab: what now, how it changed, on which hero, when in a match, what the next rank needs. */
const TABS: [StrengthsTab, string][] = [
  ["summary", "Summary"],
  ["compare", "Compare"],
  ["heroes", "Heroes"],
  ["phases", "Phases"],
  ["next", "Next rank"],
];

type Props = {
  tab: StrengthsTab;
  onTab: (tab: StrengthsTab) => void;
  accountId: number;
  mode: ModeFilter;
  /** The matches against the chosen rank, against the own rank and against the next one. */
  state: ReadingsState;
  own: ReadingsState;
  next: ReadingsState;
  size: WindowSize;
  onSize: (n: WindowSize) => void;
  tier: number | null;
  onTier: (tier: number | null) => void;
  rankReady: boolean;
  nextTier: number | null;
  onNextTier: (tier: number) => void;
  ranks: Rank[] | undefined;
  heroById: Map<number, Hero>;
  goal: NumberId | null;
  canPick: boolean;
  onDeaths: () => void;
};

export function StrengthsPage(props: Props) {
  const { tab, onTab, state, size, onSize, tier, onTier, ranks } = props;
  if (props.mode.id === "brawl") return <Panel title="Strengths"><Empty>6v6 matches only.</Empty></Panel>;
  return (
    <>
      <div className="row between">
        <div className="tabs" role="tablist" aria-label="Strengths">
          {TABS.map(([id, text]) => (
            <button key={id} type="button" role="tab" className="tab" aria-selected={tab === id} onClick={() => onTab(id)}>
              {text}
            </button>
          ))}
        </div>
        <div className="strengths-controls">
          {tab !== "next" && <RankSelect tier={tier} onTier={onTier} ranks={ranks} />}
          {tab !== "heroes" && (
            <span className="tabs" role="group" aria-label="Last matches">
              {WINDOWS.map((n) => (
                <button key={n} type="button" className="tab" aria-pressed={size === n} title={`Last ${n} matches`} onClick={() => onSize(n)}>
                  {n}
                </button>
              ))}
            </span>
          )}
        </div>
      </div>
      {tab === "next" ? (
        <NextRank state={props.next} size={size} tier={props.nextTier} onTier={props.onNextTier} ranks={ranks} />
      ) : state.error ? (
        <ErrorNote error={state.error} prefix="Strengths could not be loaded. " />
      ) : state.pending ? (
        <Panel title={TABS.find(([id]) => id === tab)?.[1]}>
          <Skeleton rows={7} height={36} />
        </Panel>
      ) : state.readings.length < MIN_SCORED ? (
        <Panel title="Strengths">
          <Empty>
            Needs {MIN_SCORED} finished 6v6 matches, {state.readings.length} so far.
          </Empty>
        </Panel>
      ) : (
        <Loaded {...props} />
      )}
    </>
  );
}

function Loaded({ tab, accountId, mode, state, own, size, onSize, tier, rankReady, ranks, heroById, goal, canPick, onDeaths }: Props) {
  const rankName = tier == null ? "all ranks" : (ranks?.find((r) => r.tier === tier)?.name ?? "this rank");
  if (tab === "summary") return <StrengthsSummary readings={state.readings.slice(0, size)} own={own.readings} goal={goal} canPick={canPick} onDeaths={onDeaths} />;
  if (tab === "compare") return <StrengthsPanel state={state} size={size} onSize={onSize} rankName={rankName} />;
  if (tab === "heroes") return <HeroStrengths state={state} heroById={heroById} />;
  return (
    <div className="grid-even">
      <PhaseTable matches={state.matches.slice(0, size)} tier={tier} rankName={rankName} ready={rankReady} />
      <SoulsCurve accountId={accountId} mode={mode} size={size} tier={tier} rankName={rankName} ready={rankReady} />
    </div>
  );
}
