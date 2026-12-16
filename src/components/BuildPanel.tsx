import type { Hero } from "../lib/api";
import { useCounterItems, useMatchups, usePhaseBuild, type RatedItem } from "../lib/builds";
import type { Filters } from "../lib/filters";
import { errorText } from "../lib/format";
import { buyTime, Delta, HeroIcon, ItemIcon, WinRate } from "./ui";

type Props = {
  heroId: number;
  enemyIds: number[];
  allyIds: number[];
  filters: Filters;
  heroById: Map<number, Hero>;
};

function ItemCard({ r, extra }: { r: RatedItem; extra?: React.ReactNode }) {
  return (
    <div className="item-card" title={`${r.item.name}: ${(r.winRate * 100).toFixed(1)}% win rate in ${r.matches} purchases`}>
      <ItemIcon item={r.item} size={38} />
      <div className="item-card-text">
        <span className="item-name">{r.item.name}</span>
        <span className="small muted">
          <WinRate rate={r.winRate} digits={1} /> <Delta value={r.delta} /> · {(r.pickRate * 100).toFixed(0)}% · {buyTime(r.avgBuyS)}
        </span>
        {extra}
      </div>
    </div>
  );
}

export function MatchupStrip({ heroId, enemyIds, allyIds, filters, heroById, size = 30 }: Props & { size?: number }) {
  const matchups = useMatchups(heroId, enemyIds, allyIds, filters);
  if (enemyIds.length === 0 && allyIds.length === 0) return null;
  const cell = (m: { heroId: number; winRate: number | null; matches: number }) => (
    <div key={m.heroId} className="matchup" title={`${heroById.get(m.heroId)?.name ?? ""}: ${m.matches} Matches`}>
      <HeroIcon hero={heroById.get(m.heroId)} size={size} />
      <WinRate rate={m.winRate} />
    </div>
  );
  return (
    <div className="matchups">
      {enemyIds.length > 0 && (
        <div className="matchup-group">
          <span className="muted small">Win rate vs</span>
          <div className="row" style={{ gap: 6 }}>{matchups.vs.map(cell)}</div>
        </div>
      )}
      {matchups.with.length > 0 && (
        <div className="matchup-group">
          <span className="muted small">Win rate with</span>
          <div className="row" style={{ gap: 6 }}>{matchups.with.map(cell)}</div>
        </div>
      )}
    </div>
  );
}

export function BuildPanel(props: Props) {
  const { heroId, enemyIds, filters, heroById } = props;
  const build = usePhaseBuild(heroId, filters);
  const counter = useCounterItems(heroId, enemyIds, filters);

  return (
    <div className="stack">
      {(enemyIds.length > 0 || props.allyIds.length > 0) && (
        <div className="card">
          <h2>Matchups</h2>
          <MatchupStrip {...props} />
        </div>
      )}

      {enemyIds.length > 0 && (
        <div className="card">
          <h2>Strong against this enemy team</h2>
          <p className="muted small" style={{ marginTop: -6 }}>
            Items that win more often than usual with this hero against these enemies. Green: points above the item's usual win rate.
          </p>
          {counter.isPending ? (
            <p className="muted">Loading …</p>
          ) : counter.error ? (
            <p className="notice error">{errorText(counter.error)}</p>
          ) : (
            <div className="stack" style={{ gap: 12 }}>
              {counter.counterItems.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>No item stands out against the whole team.</p>
              ) : (
                <div className="item-grid">
                  {counter.counterItems.map((r) => (
                    <div
                      key={r.item.id}
                      className="item-card"
                      title={`${r.item.name}: ${(r.winRate * 100).toFixed(1)}% against this team, usually ${(r.baseline * 100).toFixed(1)}%`}
                    >
                      <ItemIcon item={r.item} size={38} />
                      <div className="item-card-text">
                        <span className="item-name">{r.item.name}</span>
                        <span className="small muted">
                          <Delta value={r.delta} /> vs usual · {buyTime(r.avgBuyS)}
                        </span>
                        {r.bestAgainst != null && r.bestDelta > 0 && (
                          <span className="small muted hero-cell" style={{ gap: 4 }}>
                            esp. vs <HeroIcon hero={heroById.get(r.bestAgainst)} size={16} /> <Delta value={r.bestDelta} />
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div>
                <span className="muted small">Against single enemies</span>
                <div className="enemy-counters">
                  {counter.byEnemy.map((e) => (
                    <div key={e.heroId} className="enemy-counter">
                      <HeroIcon hero={heroById.get(e.heroId)} size={30} />
                      {e.items.length === 0 ? (
                        <span className="muted small">nothing stands out</span>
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
            </div>
          )}
        </div>
      )}

      <div className="card">
        <h2>Build by game phase</h2>
        <p className="muted small" style={{ marginTop: -6 }}>
          Each item is only compared with purchases in the same phase. Numbers: win rate, difference to the phase average, buy rate, average buy time.
        </p>
        {build.isPending ? (
          <p className="muted">Loading …</p>
        ) : build.error ? (
          <p className="notice error">{errorText(build.error)}</p>
        ) : (
          <div className="phases">
            {build.phases.map(({ phase, core, situational }) => (
              <div key={phase.id} className="phase">
                <div className="phase-head">
                  <strong>{phase.label}</strong> <span className="muted small">{phase.range}</span>
                </div>
                <span className="muted small">Core</span>
                {core.length ? core.map((r) => <ItemCard key={r.item.id} r={r} />) : <span className="muted small">not enough data</span>}
                {situational.length > 0 && <span className="muted small" style={{ marginTop: 6 }}>Situational</span>}
                {situational.map((r) => <ItemCard key={r.item.id} r={r} />)}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
