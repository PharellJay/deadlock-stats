import { useMemo, useState } from "react";
import { BestPicks } from "../components/BestPicks";
import { FilterMenu } from "../components/FilterMenu";
import { TeamPicker, type Teams } from "../components/TeamPicker";
import { FEW_TIER_MATCHES, TierBoard, ViewSwitch } from "../components/TierBoard";
import { Empty, ErrorNote, HeroIcon, Panel, Sample, Skeleton, WinRate } from "../components/ui";
import { useHeroById } from "../lib/assets";
import type { Filters } from "../lib/filters";
import { compact, percent } from "../lib/format";
import { HERO_TIERS, useHeroRows } from "../lib/heroRows";
import { usePlayerHeroStats } from "../lib/live";
import { MODES } from "../lib/profileStats";

/** Beside the tier list this many of the player's own heroes fit without scrolling. */
const OWN_HEROES = 12;
/** A hero tried once or twice says nothing. */
const MIN_OWN_MATCHES = 3;

/** All heroes: how good they are right now, or with enemies picked, who does best against them. A hero opens on its own page. */
export function HeroesPage({
  teams,
  onTeams,
  filters,
  onFilters,
  ownAccountId,
  onHero,
}: {
  teams: Teams;
  onTeams: (teams: Teams) => void;
  filters: Filters;
  onFilters: (filters: Filters) => void;
  ownAccountId: number | null;
  onHero: (id: number) => void;
}) {
  const heroById = useHeroById();
  const ownStats = usePlayerHeroStats(ownAccountId != null ? [ownAccountId] : [], MODES[0]?.params);
  const own = useMemo(
    () => new Map((ownStats.data ?? []).filter((h) => h.matches_played > 0).map((h) => [h.hero_id, { wins: h.wins, matches: h.matches_played }])),
    [ownStats.data],
  );
  const ownRows = [...own].filter(([id, h]) => h.matches >= MIN_OWN_MATCHES && heroById.has(id)).sort((a, b) => b[1].matches - a[1].matches).slice(0, OWN_HEROES);
  const picking = teams.enemyIds.length + teams.allyIds.length > 0;

  return (
    <>
      <TeamPicker teams={teams} onTeams={onTeams}>
        <FilterMenu filters={filters} onChange={onFilters} />
      </TeamPicker>
      {picking ? (
        <BestPicks teams={teams} filters={filters} own={own} onHero={onHero} />
      ) : (
        <div className={ownRows.length || ownStats.isLoading ? "list-side" : undefined}>
          <TierList filters={filters} onHero={onHero} />
          {ownStats.isLoading ? (
            <Panel title="Your heroes">
              <Skeleton rows={8} height={26} />
            </Panel>
          ) : (
            ownRows.length > 0 && (
              <Panel title="Your heroes" aside="Win rate" flush>
                <div className="own-heroes">
                  {ownRows.map(([id, h]) => (
                    <button key={id} type="button" className="hero-line" onClick={() => onHero(id)}>
                      <HeroIcon hero={heroById.get(id)} size={26} title="" />
                      <span className="ellipsis">{heroById.get(id)?.name}</span>
                      <WinRate rate={h.wins / h.matches} digits={1} games={h.matches} />
                      <Sample n={h.matches} />
                    </button>
                  ))}
                </div>
              </Panel>
            )
          )}
        </div>
      )}
    </>
  );
}

function TierList({ filters, onHero }: { filters: Filters; onHero: (id: number) => void }) {
  const [view, setView] = useState<"tiers" | "list">("tiers");
  const { rows, isPending, error } = useHeroRows(filters);
  return (
    <Panel title={<span title="By win rate; few matches count less">Tier list</span>} aside={<ViewSwitch view={view} onView={setView} />} flush>
      {isPending ? (
        <Skeleton rows={6} height={70} />
      ) : error ? (
        <ErrorNote error={error} prefix="Hero stats could not be loaded. " />
      ) : rows.length === 0 ? (
        <Empty>No matches. Widen the filters.</Empty>
      ) : view === "tiers" ? (
        <TierBoard
          selected={null}
          onSelect={onHero}
          tiers={HERO_TIERS.map((t) => ({
            id: t.id,
            hint: t.hint,
            entries: rows
              .filter((r) => r.tier === t.id)
              .map((r) => ({
                key: r.hero.id,
                label: `${r.hero.name}: ${percent(r.winRate)} win rate, ${percent(r.pickRate)} pick rate, ${compact(r.matches)} matches`,
                icon: <HeroIcon hero={r.hero} size={40} title="" />,
                stat: <WinRate rate={r.winRate} digits={1} tone={false} />,
                few: r.matches < FEW_TIER_MATCHES,
              })),
          }))}
        />
      ) : (
        <table>
          <thead>
            <tr>
              <th>Tier</th>
              <th>Hero</th>
              <th className="n">Win rate</th>
              <th className="n">Pick rate</th>
              <th className="n">Matches</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.hero.id} className="clickable" onClick={() => onHero(r.hero.id)}>
                <td>
                  <span className={`tier tier-${r.tier}`}>{r.tier}</span>
                </td>
                <td>
                  <button type="button" className="link inline strong">
                    <HeroIcon hero={r.hero} size={30} />
                    {r.hero.name}
                  </button>
                </td>
                <td className="n strong">
                  <WinRate rate={r.winRate} digits={1} />
                </td>
                <td className="n">{percent(r.pickRate)}</td>
                <td className="n muted">{compact(r.matches)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
