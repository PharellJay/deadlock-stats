import type { Hero } from "../lib/api";
import { useCounterItems, useImbueTargets, useMatchups, usePhaseBuild, type ImbueTarget, type RatedItem } from "../lib/builds";
import type { Filters } from "../lib/filters";
import { percent } from "../lib/format";
import type { ReactNode } from "react";
import { RecommendedBuildView } from "./RecommendedBuild";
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
          bought in {percent(r.pickRate, 0)} {r.avgBuyS != null && `· ${buyTime(r.avgBuyS)}`}
        </span>
        <ImbueLine target={imbue} />
      </div>
    </div>
  );
}

/** The build card on Live and Builds: matchups against and with the teams, then the build itself. */
export function BuildCard({ aside, ...props }: Props & { aside: ReactNode }) {
  const { heroId, enemyIds, filters, heroById } = props;
  return (
    <Panel title={enemyIds.length > 0 ? "Build against this team" : "Build"} aside={aside}>
      <MatchupStrip {...props} />
      <RecommendedBuildView heroId={heroId} enemyIds={enemyIds} filters={filters} heroById={heroById} />
    </Panel>
  );
}

function MatchupStrip({ heroId, enemyIds, allyIds, filters, heroById, size = 30 }: Props & { size?: number }) {
  const matchups = useMatchups(heroId, enemyIds, allyIds, filters);
  if (enemyIds.length === 0 && allyIds.length === 0) return null;
  const cell = (m: { heroId: number; winRate: number | null; matches: number }) => (
    <div key={m.heroId} className="matchup" title={`${heroById.get(m.heroId)?.name ?? ""}: ${m.matches} matches`}>
      <HeroIcon hero={heroById.get(m.heroId)} size={size} />
      <WinRate rate={m.winRate} />
      {matchups.isPending ? <span className="sample">…</span> : <Sample n={m.matches} />}
    </div>
  );
  return (
    <div className="matchups">
      {enemyIds.length > 0 && (
        <div className="matchup-group">
          <span className="label">{heroById.get(heroId)?.name ?? "Hero"} win rate vs</span>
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

export function BuildPanel(props: Props) {
  const { heroId, enemyIds, filters, heroById } = props;
  const build = usePhaseBuild(heroId, filters);
  const counter = useCounterItems(heroId, enemyIds, filters);
  const { targets } = useImbueTargets(heroId, filters);

  return (
    <div className="stack">
      <Panel title="All items by game phase">
        <details className="why" style={{ marginBottom: 12 }}>
          <summary>How items are compared</summary>
          <p>
            Each item is only compared with items of the same price bought in the same phase. Per item: win rate, points above those
            items, purchases, how often it is bought and when.
          </p>
        </details>
        {build.isPending ? (
          <div className="phases">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} rows={6} height={44} />
            ))}
          </div>
        ) : build.error ? (
          <ErrorNote error={build.error} prefix="Phase build could not be loaded. " />
        ) : (
          <div className="phases">
            {build.phases.map(({ phase, core, situational }) => (
              <div key={phase.id} className="phase">
                <div className="col-head">
                  <strong>{phase.label}</strong>
                  <span>{phase.range}</span>
                </div>
                <span className="label">Core</span>
                {core.length ? core.map((r) => <ItemCard key={r.item.id} r={r} imbue={targets.get(r.item.id)} />) : <span className="col-empty">Not enough matches yet.</span>}
                {situational.length > 0 && <span className="label">Situational</span>}
                {situational.map((r) => (
                  <ItemCard key={r.item.id} r={r} imbue={targets.get(r.item.id)} />
                ))}
              </div>
            ))}
          </div>
        )}
      </Panel>

      {enemyIds.length > 0 && (
        <Panel title="Strong against this enemy team">
          <p className="card-intro">Points above the item's usual win rate with this hero, against these enemies.</p>
          {counter.isPending ? (
            <Skeleton rows={3} height={44} />
          ) : counter.error ? (
            <ErrorNote error={counter.error} prefix="Counter items could not be loaded. " />
          ) : (
            <div className="stack">
              {counter.counterItems.length === 0 ? (
                <Empty>No item stands out against the whole team.</Empty>
              ) : (
                <div className="item-grid">
                  {counter.counterItems.map((r) => (
                    <div
                      key={r.item.id}
                      className="build-item"
                      title={`${r.item.name}: ${percent(r.winRate)} against this team, usually ${percent(r.baseline)}`}
                    >
                      <ItemIcon item={r.item} size={36} />
                      <div className="build-item-text">
                        <span className="item-name">{r.item.name}</span>
                        <span className="item-stats">
                          <Delta value={r.delta} /> vs usual <Sample n={r.matches} unit="buys" />
                        </span>
                        {r.bestAgainst != null && r.bestDelta > 0 && (
                          <span className="item-stats">
                            esp. vs <HeroIcon hero={heroById.get(r.bestAgainst)} size={16} /> <Delta value={r.bestDelta} />
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div>
                <span className="label">Against single enemies</span>
                <div className="enemy-counters">
                  {counter.byEnemy.map((e) => (
                    <div key={e.heroId} className="enemy-counter">
                      <HeroIcon hero={heroById.get(e.heroId)} size={30} />
                      {e.items.length === 0 ? (
                        <span className="muted small">nothing stands out</span>
                      ) : (
                        e.items.map((x) => (
                          <span
                            key={x.item.id}
                            className="enemy-counter-item"
                            title={`${x.item.name}: ${x.matches} purchases vs ${heroById.get(e.heroId)?.name ?? ""}`}
                          >
                            <ItemIcon item={x.item} size={28} />
                            <Delta value={x.delta} />
                          </span>
                        ))
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}
