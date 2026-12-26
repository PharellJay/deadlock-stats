import type { Hero } from "../lib/api";
import { useCounterItems, useImbueTargets, useMatchups, usePhaseBuild, type ImbueTarget } from "../lib/builds";
import type { RatedItem } from "../lib/buildSelection";
import type { Filters } from "../lib/filters";
import { percent } from "../lib/format";
import { useState, type ReactNode } from "react";
import { AbilityOrderView, ClosestBuilds, RecommendedBuildView } from "./RecommendedBuild";
import { buyTime, Delta, Empty, ErrorNote, HeroIcon, ImbueLine, ItemIcon, Panel, Sample, Skeleton, WinRate } from "./ui";

type Props = {
  heroId: number;
  enemyIds: number[];
  allyIds: number[];
  filters: Filters;
  heroById: Map<number, Hero>;
};

function ItemCard({ r, imbue }: { r: RatedItem; imbue?: ImbueTarget }) {
  return (
    <div className="build-item">
      <ItemIcon item={r.item} size={36} />
      <div className="build-item-text">
        <span className="item-name">{r.item.name}</span>
        <span className="item-stats">
          <WinRate rate={r.winRate} digits={1} tone={false} /> <Delta value={r.delta} /> <Sample n={r.matches} unit="buys" />
        </span>
        <span className="item-stats">
          {percent(r.pickRate, 0)} buy it {r.avgBuyS != null && `· ${buyTime(r.avgBuyS)}`}
        </span>
        <ImbueLine target={imbue} />
      </div>
    </div>
  );
}

const TABS = [
  { id: "build", label: "Build" },
  { id: "counters", label: "Counters" },
  { id: "skills", label: "Skill order" },
  { id: "items", label: "All items" },
  { id: "published", label: "Published builds" },
] as const;
type TabId = (typeof TABS)[number]["id"];

/** The build card on Live: the build first, everything around it one tab away. */
export function BuildCard({ aside, ...props }: Props & { aside: ReactNode }) {
  const { heroId, enemyIds, filters, heroById } = props;
  const [picked, setPicked] = useState<TabId>("build");
  const tabs = TABS.filter((t) => t.id !== "counters" || enemyIds.length > 0);
  const tab = tabs.some((t) => t.id === picked) ? picked : "build";
  return (
    <Panel
      title={
        <span className="tabs" role="tablist" aria-label="Build">
          {tabs.map((t) => (
            <button key={t.id} type="button" role="tab" className="tab" aria-selected={tab === t.id} onClick={() => setPicked(t.id)}>
              {t.label}
            </button>
          ))}
        </span>
      }
      aside={aside}
    >
      {tab === "build" && (
        <>
          <MatchupStrip {...props} />
          <RecommendedBuildView heroId={heroId} enemyIds={enemyIds} filters={filters} heroById={heroById} />
        </>
      )}
      {tab === "counters" && <CounterItems {...props} />}
      {tab === "skills" && <AbilityOrderView heroId={heroId} filters={filters} />}
      {tab === "items" && <PhaseItems {...props} />}
      {tab === "published" && <ClosestBuilds heroId={heroId} enemyIds={enemyIds} filters={filters} />}
    </Panel>
  );
}

function MatchupStrip({ heroId, enemyIds, allyIds, filters, heroById }: Props) {
  const matchups = useMatchups(heroId, enemyIds, allyIds, filters);
  if (enemyIds.length === 0 && allyIds.length === 0) return null;
  const cell = (m: { heroId: number; winRate: number | null; matches: number }) => (
    <div key={m.heroId} className="matchup" title={`${heroById.get(m.heroId)?.name ?? ""}: ${m.matches} matches`}>
      <HeroIcon hero={heroById.get(m.heroId)} size={26} />
      {matchups.isPending ? <span className="muted">…</span> : <WinRate rate={m.winRate} games={m.matches} />}
    </div>
  );
  return (
    <div className="matchups">
      {enemyIds.length > 0 && (
        <div className="matchup-group">
          <span className="label">Against</span>
          <div className="matchup-list">{matchups.vs.map(cell)}</div>
        </div>
      )}
      {matchups.with.length > 0 && (
        <div className="matchup-group">
          <span className="label">With</span>
          <div className="matchup-list">{matchups.with.map(cell)}</div>
        </div>
      )}
    </div>
  );
}

/** Every item that does well in a phase, compared with items of the same price. */
export function PhaseItems({ heroId, filters }: Pick<Props, "heroId" | "filters">) {
  const build = usePhaseBuild(heroId, filters);
  const { targets } = useImbueTargets(heroId, filters);
  if (build.isPending)
    return (
      <div className="phases">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} rows={6} height={44} />
        ))}
      </div>
    );
  if (build.error) return <ErrorNote error={build.error} prefix="Items could not be loaded. " />;
  return (
    <>
      <div className="phases">
        {build.phases.map(({ phase, core, situational }) => (
          <div key={phase.id} className="phase">
            <div className="col-head">
              <strong>{phase.label}</strong>
              <span>{phase.range}</span>
            </div>
            <span className="label">Core</span>
            {core.length ? core.map((r) => <ItemCard key={r.item.id} r={r} imbue={targets.get(r.item.id)} />) : <span className="col-empty">Not enough matches.</span>}
            {situational.length > 0 && <span className="label">Situational</span>}
            {situational.map((r) => (
              <ItemCard key={r.item.id} r={r} imbue={targets.get(r.item.id)} />
            ))}
          </div>
        ))}
      </div>
      <details className="why build-legend">
        <summary>How to read this</summary>
        <p>Win rate, points above items of the same price in the same phase, and purchases.</p>
      </details>
    </>
  );
}

/** Items that win more than usual against this enemy team, together and enemy by enemy. */
export function CounterItems({ heroId, enemyIds, filters, heroById }: Omit<Props, "allyIds">) {
  const counter = useCounterItems(heroId, enemyIds, filters);
  if (counter.isPending) return <Skeleton rows={3} height={44} />;
  if (counter.error) return <ErrorNote error={counter.error} prefix="Counters could not be loaded. " />;
  return (
    <div className="stack">
      {counter.counterItems.length === 0 ? (
        <Empty>No item stands out against the whole team.</Empty>
      ) : (
        <div className="item-grid">
          {counter.counterItems.map((r) => (
            <div key={r.item.id} className="build-item" title={`${r.item.name}: ${percent(r.winRate)} against this team, usually ${percent(r.baseline)}`}>
              <ItemIcon item={r.item} size={36} />
              <div className="build-item-text">
                <span className="item-name">{r.item.name}</span>
                <span className="item-stats">
                  <Delta value={r.delta} /> <Sample n={r.matches} unit="buys" />
                </span>
                {r.bestAgainst != null && r.bestDelta > 0 && (
                  <span className="item-stats">
                    vs <HeroIcon hero={heroById.get(r.bestAgainst)} size={16} /> <Delta value={r.bestDelta} />
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="enemy-counters">
        {counter.byEnemy.map((e) => (
          <div key={e.heroId} className="enemy-counter">
            <HeroIcon hero={heroById.get(e.heroId)} size={30} />
            {e.items.length === 0 ? (
              <span className="muted small">–</span>
            ) : (
              e.items.map((x) => (
                <span key={x.item.id} className="enemy-counter-item" title={`${x.item.name}: ${x.matches} purchases vs ${heroById.get(e.heroId)?.name ?? ""}`}>
                  <ItemIcon item={x.item} size={28} />
                  <Delta value={x.delta} />
                </span>
              ))
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
