import { useMemo, useState } from "react";
import { BuildCard, BuildPanel } from "../components/BuildPanel";
import { FilterBar } from "../components/FilterBar";
import { AbilityOrderView, CopyBuildButton } from "../components/RecommendedBuild";
import { filterHeroes, HeroGrid, HeroSearch, HeroSlots, toggleCapped } from "../components/HeroSearch";
import { HeroIcon, Note, PageHeader, Panel } from "../components/ui";
import { useHeroById, useHeroes } from "../lib/assets";
import { defaultFilters, type Filters } from "../lib/filters";
import type { BuildPreset } from "./Live";

type Mode = "hero" | "enemy" | "ally";
const MAX_TEAM = 6;
const MODE_TEXT: Record<Mode, { label: string; placeholder: string }> = {
  hero: { label: "Pick your hero", placeholder: "Type your hero's name" },
  enemy: { label: "Pick enemies", placeholder: "Type an enemy's hero" },
  ally: { label: "Pick your team", placeholder: "Type a teammate's hero" },
};

/** The build explorer. The hero is shared with the Best builds and High elo builds pages. */
export function BuildsPage({ preset, heroId, onHero }: { preset: BuildPreset | null; heroId: number | null; onHero: (id: number) => void }) {
  const heroes = useHeroes();
  const heroById = useHeroById();
  const sorted = heroes.data ?? [];
  const [enemyIds, setEnemyIds] = useState<number[]>(preset?.enemyIds ?? []);
  const [allyIds, setAllyIds] = useState<number[]>(preset?.allyIds.filter((id) => id !== preset.heroId) ?? []);
  const [mode, setMode] = useState<Mode>(preset || heroId != null ? "enemy" : "hero");
  const [filters, setFilters] = useState<Filters>(defaultFilters);
  // The hero grid takes three rows; once the hero is chosen it folds away until a target is clicked.
  const [gridOpen, setGridOpen] = useState(heroId == null && !preset);
  // Typing narrows the hero grid; Enter picks the first match.
  const [search, setSearch] = useState("");

  const showGrid = gridOpen || heroId == null;
  const shown = useMemo(() => filterHeroes(sorted, search), [sorted, search]);
  /** A target opens the grid for it; the open one closes it again. */
  const choose = (target: Mode) => {
    if (showGrid && mode === target && heroId != null) {
      setGridOpen(false);
    } else {
      setMode(target);
      setGridOpen(true);
    }
  };

  const pick = (id: number) => {
    setSearch("");
    if (mode === "hero") {
      onHero(id);
      setEnemyIds((l) => l.filter((x) => x !== id));
      setAllyIds((l) => l.filter((x) => x !== id));
      setMode("enemy");
      setGridOpen(false);
    } else if (mode === "enemy") {
      setEnemyIds((l) => toggleCapped(l, id, MAX_TEAM));
    } else if (id !== heroId) {
      setAllyIds((l) => toggleCapped(l, id, MAX_TEAM - 1));
    }
  };

  const hero = heroId != null ? heroById.get(heroId) : undefined;

  return (
    <>
      <PageHeader
        title="Builds"
        subtitle="The build for your hero, tuned to the enemies and your team. Add enemies for counter items."
        actions={<FilterBar filters={filters} onChange={setFilters} />}
      />

      <Panel>
        <div className="picker">
          <div className="picker-head">
            <button
              type="button"
              className={`picker-target${showGrid && mode === "hero" ? " active" : ""}`}
              aria-label={hero ? `Your hero: ${hero.name}` : "Your hero"}
              aria-expanded={showGrid && mode === "hero"}
              onClick={() => choose("hero")}
            >
              {hero ? <HeroIcon hero={hero} size={30} /> : <span className="slot" style={{ width: 30, height: 30 }} />}
              {hero ? hero.name : "Your hero"}
            </button>
            <div className="picker-side">
              <button
                type="button"
                className={`picker-target enemy${showGrid && mode === "enemy" ? " active" : ""}`}
                aria-expanded={showGrid && mode === "enemy"}
                onClick={() => choose("enemy")}
              >
                Enemies <span className="num muted">{enemyIds.length}/{MAX_TEAM}</span>
              </button>
              <HeroSlots ids={enemyIds} max={MAX_TEAM} heroById={heroById} onRemove={(id) => setEnemyIds((l) => l.filter((x) => x !== id))} />
            </div>
            <div className="picker-side">
              <button
                type="button"
                className={`picker-target ally${showGrid && mode === "ally" ? " active" : ""}`}
                aria-expanded={showGrid && mode === "ally"}
                onClick={() => choose("ally")}
              >
                Your team <span className="num muted">{allyIds.length}/{MAX_TEAM - 1}</span>
              </button>
              <HeroSlots ids={allyIds} max={MAX_TEAM - 1} heroById={heroById} onRemove={(id) => setAllyIds((l) => l.filter((x) => x !== id))} />
            </div>
            {(enemyIds.length > 0 || allyIds.length > 0) && (
              <button
                type="button"
                className="btn ghost tiny"
                onClick={() => {
                  setEnemyIds([]);
                  setAllyIds([]);
                }}
              >
                Clear teams
              </button>
            )}
            {showGrid && heroId != null && (
              <button type="button" className="btn tiny picker-done" onClick={() => setGridOpen(false)}>
                Done
              </button>
            )}
          </div>
          {showGrid && (
            <HeroSearch
              value={search}
              onChange={setSearch}
              onEnter={() => shown[0] && pick(shown[0].id)}
              placeholder={MODE_TEXT[mode].placeholder}
            />
          )}
          {showGrid && (
            <HeroGrid
              heroes={shown}
              search={search}
              label={MODE_TEXT[mode].label}
              stateOf={(id) => (id === heroId ? "hero" : enemyIds.includes(id) ? "enemy" : allyIds.includes(id) ? "ally" : "")}
              onPick={pick}
            />
          )}
        </div>
      </Panel>

      {heroId == null ? (
        <Note plain>Pick your hero above. Enemies and your team are optional; with them the build adds counters and matchups.</Note>
      ) : (
        <>
          <BuildCard
            heroId={heroId}
            enemyIds={enemyIds}
            allyIds={allyIds}
            filters={filters}
            heroById={heroById}
            aside={<CopyBuildButton heroId={heroId} enemyIds={enemyIds} filters={filters} />}
          />
          <BuildPanel heroId={heroId} enemyIds={enemyIds} allyIds={allyIds} filters={filters} heroById={heroById} />
          <Panel title="Skill order">
            <AbilityOrderView heroId={heroId} filters={filters} />
          </Panel>
        </>
      )}
    </>
  );
}
