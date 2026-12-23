import { useMemo, useState } from "react";
import { FilterBar } from "../components/FilterBar";
import { filterHeroes, HeroGrid, HeroSearch, HeroSlots, toggleCapped } from "../components/HeroSearch";
import { Delta, Empty, ErrorNote, HeroIcon, Note, PageHeader, Panel, Sample, Skeleton, WinRate } from "../components/ui";
import type { Hero } from "../lib/api";
import { useHeroById, useHeroes } from "../lib/assets";
import { rankCounterPicks, type CounterPick, type Pairing } from "../lib/counterPick";
import { useCounters, useHeroStats, useSynergies, type Filters } from "../lib/filters";
import { count, percent } from "../lib/format";
import type { BuildPreset } from "./Live";

type Mode = "enemy" | "ally";
const MAX_ENEMIES = 6;
const MAX_ALLIES = 5;
/** Rows before "Show all". */
const TOP = 12;
/** A pairing with fewer matches is marked: its estimate leans on the hero's base rate. */
const FEW = 100;

/** Counter picks: which hero does best against an enemy team, and with given teammates. */
export function MatchupsPage({
  filters,
  onFilters,
  onOpenBuilds,
}: {
  filters: Filters;
  onFilters: (filters: Filters) => void;
  onOpenBuilds: (preset: BuildPreset) => void;
}) {
  const heroes = useHeroes();
  const heroById = useHeroById();
  const sorted = heroes.data ?? [];
  const [enemyIds, setEnemyIds] = useState<number[]>([]);
  const [allyIds, setAllyIds] = useState<number[]>([]);
  const [mode, setMode] = useState<Mode>("enemy");
  const [gridOpen, setGridOpen] = useState(true);
  const [all, setAll] = useState(false);
  const [search, setSearch] = useState("");
  const listed = useMemo(() => filterHeroes(sorted, search), [sorted, search]);

  const stats = useHeroStats(filters);
  const counters = useCounters(filters);
  const synergies = useSynergies(filters);
  const picks = useMemo(
    () =>
      rankCounterPicks(enemyIds, allyIds, (stats.data ?? []).filter((r) => heroById.has(r.hero_id)), counters.data ?? [], synergies.data ?? []),
    [enemyIds, allyIds, stats.data, counters.data, synergies.data, heroById],
  );

  const choose = (target: Mode) => {
    if (gridOpen && mode === target) setGridOpen(false);
    else {
      setMode(target);
      setGridOpen(true);
    }
  };
  const pick = (id: number) => {
    const [list, setList, max, other] =
      mode === "enemy" ? [enemyIds, setEnemyIds, MAX_ENEMIES, allyIds] : [allyIds, setAllyIds, MAX_ALLIES, enemyIds];
    setSearch("");
    if (other.includes(id)) return;
    setList(toggleCapped(list, id, max));
  };
  const pending = stats.isPending || counters.isPending || (allyIds.length > 0 && synergies.isPending);
  const error = stats.error ?? counters.error ?? (allyIds.length > 0 ? synergies.error : null);
  const shown = all ? picks : picks.slice(0, TOP);

  return (
    <>
      <PageHeader
        title="Matchups"
        subtitle="Pick the enemy team, and your teammates if you know them. Heroes are ranked by how they fare against exactly this team."
        actions={<FilterBar filters={filters} onChange={onFilters} />}
      />

      <Panel>
        <div className="picker">
          <div className="picker-head">
            <div className="picker-side">
              <button
                type="button"
                className={`picker-target enemy${gridOpen && mode === "enemy" ? " active" : ""}`}
                aria-expanded={gridOpen && mode === "enemy"}
                onClick={() => choose("enemy")}
              >
                Enemies <span className="num muted">{enemyIds.length}/{MAX_ENEMIES}</span>
              </button>
              <HeroSlots ids={enemyIds} max={MAX_ENEMIES} heroById={heroById} onRemove={(id) => setEnemyIds((l) => l.filter((x) => x !== id))} />
            </div>
            <div className="picker-side">
              <button
                type="button"
                className={`picker-target ally${gridOpen && mode === "ally" ? " active" : ""}`}
                aria-expanded={gridOpen && mode === "ally"}
                onClick={() => choose("ally")}
              >
                Your team <span className="num muted">{allyIds.length}/{MAX_ALLIES}</span>
              </button>
              <HeroSlots ids={allyIds} max={MAX_ALLIES} heroById={heroById} onRemove={(id) => setAllyIds((l) => l.filter((x) => x !== id))} />
            </div>
            {(enemyIds.length > 0 || allyIds.length > 0) && (
              <button
                type="button"
                className="btn ghost tiny"
                onClick={() => {
                  setEnemyIds([]);
                  setAllyIds([]);
                  setGridOpen(true);
                }}
              >
                Clear teams
              </button>
            )}
            {gridOpen && enemyIds.length + allyIds.length > 0 && (
              <button type="button" className="btn tiny picker-done" onClick={() => setGridOpen(false)}>
                Done
              </button>
            )}
          </div>
          {gridOpen && (
            <HeroSearch
              value={search}
              onChange={setSearch}
              onEnter={() => listed[0] && pick(listed[0].id)}
              placeholder={mode === "enemy" ? "Type an enemy's hero" : "Type a teammate's hero"}
            />
          )}
          {gridOpen && (
            <HeroGrid
              heroes={listed}
              search={search}
              label={mode === "enemy" ? "Pick enemies" : "Pick your teammates"}
              stateOf={(id) => (enemyIds.includes(id) ? "enemy" : allyIds.includes(id) ? "ally" : "")}
              onPick={pick}
            />
          )}
        </div>
      </Panel>

      {enemyIds.length === 0 && allyIds.length === 0 ? (
        <Note plain>Pick the enemies above. The heroes that win most against them show up here, with each matchup on its own.</Note>
      ) : pending ? (
        <Skeleton rows={8} height={44} />
      ) : error ? (
        <ErrorNote error={error} prefix="Matchups could not be loaded. " />
      ) : picks.length === 0 ? (
        <Empty>No hero has enough matches in this period and rank range. Widen the filters above.</Empty>
      ) : (
        <Panel title="Best picks" aside={<span>{picks.length} heroes</span>} flush>
          <details className="why" style={{ padding: "0 16px 8px" }}>
            <summary>How heroes are ranked</summary>
            <p>
              Expected win rate: the hero's usual win rate, moved by each matchup. Matchups with few matches count less, so a lucky
              handful of games does not top the list. Faded matchups have fewer than {FEW} matches. Click a hero for its build against
              this team.
            </p>
          </details>
          <table className="table-tight counter-table">
            <thead>
              <tr>
                <th>Hero</th>
                <th className="n">Expected</th>
                <th className="n">vs usual</th>
                <th className="n" title="Matches in the matchups below">Matches</th>
                {enemyIds.length > 0 && <th>Against</th>}
                {allyIds.length > 0 && <th>With</th>}
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <PickRow
                  key={p.heroId}
                  pick={p}
                  heroById={heroById}
                  showVs={enemyIds.length > 0}
                  showWith={allyIds.length > 0}
                  onOpen={() => onOpenBuilds({ heroId: p.heroId, enemyIds, allyIds })}
                />
              ))}
            </tbody>
          </table>
          {picks.length > TOP && (
            <div style={{ padding: "10px 16px" }}>
              <button type="button" className="btn ghost tiny" onClick={() => setAll((a) => !a)}>
                {all ? `Show the top ${TOP}` : `Show all ${picks.length}`}
              </button>
            </div>
          )}
        </Panel>
      )}
    </>
  );
}

function PickRow({
  pick,
  heroById,
  showVs,
  showWith,
  onOpen,
}: {
  pick: CounterPick;
  heroById: Map<number, Hero>;
  showVs: boolean;
  showWith: boolean;
  onOpen: () => void;
}) {
  const hero = heroById.get(pick.heroId);
  return (
    <tr className="clickable" onClick={onOpen}>
      <td>
        <button type="button" className="link inline strong">
          <HeroIcon hero={hero} size={30} />
          {hero?.name ?? pick.heroId}
        </button>
      </td>
      <td className="n strong">
        <WinRate rate={pick.expected} digits={1} tone={false} />
      </td>
      <td className="n" title={`Usually ${percent(pick.base)} over ${count(pick.baseMatches)} matches`}>
        <Delta value={pick.expected - pick.base} />
      </td>
      <td className="n">
        <Sample n={[...pick.vs, ...pick.with].reduce((n, p) => n + p.matches, 0)} />
      </td>
      {showVs && (
        <td>
          <Pairings list={pick.vs} heroById={heroById} label="against" />
        </td>
      )}
      {showWith && (
        <td>
          <Pairings list={pick.with} heroById={heroById} label="with" />
        </td>
      )}
    </tr>
  );
}

/** One small cell per enemy or teammate: its icon and how much it moves the win rate. */
function Pairings({ list, heroById, label }: { list: Pairing[]; heroById: Map<number, Hero>; label: string }) {
  return (
    <div className="pairings">
      {list.map((p) => {
        const name = heroById.get(p.heroId)?.name ?? String(p.heroId);
        const few = p.matches < FEW;
        return (
          <span
            key={p.heroId}
            className={`pairing${few ? " few" : ""}`}
            title={
              p.winRate == null
                ? `${label} ${name}: no matches`
                : `${label} ${name}: ${percent(p.winRate)} over ${count(p.matches)} matches${few ? " (few, counts less)" : ""}`
            }
          >
            <HeroIcon hero={heroById.get(p.heroId)} size={22} title="" />
            <span className={`num ${Math.abs(p.shift) < 0.5 ? "muted" : p.shift > 0 ? "good" : "bad"}`}>
              {p.shift >= 0 ? "+" : "−"}
              {Math.abs(p.shift).toFixed(1)}
            </span>
          </span>
        );
      })}
    </div>
  );
}
