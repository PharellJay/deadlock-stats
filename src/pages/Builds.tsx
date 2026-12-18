import { useEffect, useMemo, useState } from "react";
import { BuildPanel, MatchupStrip } from "../components/BuildPanel";
import { FilterBar } from "../components/FilterBar";
import { AbilityOrderView, CopyBuildButton } from "../components/RecommendedBuild";
import { HeroIcon, Note, PageHeader, Panel } from "../components/ui";
import { useHeroById, useHeroes } from "../lib/assets";
import { defaultFilters, type Filters } from "../lib/filters";
import type { BuildPreset } from "./Live";

type Mode = "hero" | "enemy" | "ally";
const MAX_TEAM = 6;

/** The build explorer. The hero is shared with the Best builds and High elo builds pages. */
export function BuildsPage({ preset, heroId, onHero }: { preset: BuildPreset | null; heroId: number | null; onHero: (id: number) => void }) {
  const heroes = useHeroes();
  const heroById = useHeroById();
  const sorted = useMemo(() => (heroes.data ?? []).slice().sort((a, b) => a.name.localeCompare(b.name)), [heroes.data]);
  const setHeroId = onHero;
  const [enemyIds, setEnemyIds] = useState<number[]>(preset?.enemyIds ?? []);
  const [allyIds, setAllyIds] = useState<number[]>(preset?.allyIds.filter((id) => id !== preset.heroId) ?? []);
  const [mode, setMode] = useState<Mode>(preset || heroId != null ? "enemy" : "hero");
  const [filters, setFilters] = useState<Filters>(defaultFilters);
  // The hero grid takes three rows; once the hero is chosen it folds away until a target is clicked.
  const [gridOpen, setGridOpen] = useState(heroId == null && !preset);

  useEffect(() => {
    if (!preset) return;
    setHeroId(preset.heroId);
    setEnemyIds(preset.enemyIds);
    setAllyIds(preset.allyIds.filter((id) => id !== preset.heroId));
    setGridOpen(false);
  }, [preset]);

  const showGrid = gridOpen || heroId == null;
  /** A target opens the grid for it; the open one closes it again. */
  const choose = (target: Mode) => {
    if (showGrid && mode === target && heroId != null) {
      setGridOpen(false);
    } else {
      setMode(target);
      setGridOpen(true);
    }
  };

  const toggle = (list: number[], id: number) =>
    list.includes(id) ? list.filter((x) => x !== id) : list.length >= MAX_TEAM ? list : [...list, id];

  const pick = (id: number) => {
    if (mode === "hero") {
      setHeroId(id);
      setEnemyIds((l) => l.filter((x) => x !== id));
      setAllyIds((l) => l.filter((x) => x !== id));
      setMode("enemy");
      setGridOpen(false);
    } else if (mode === "enemy") {
      setEnemyIds((l) => toggle(l, id));
    } else if (id !== heroId) {
      setAllyIds((l) => toggle(l, id));
    }
  };

  const slot = (ids: number[], max: number, onRemove: (id: number) => void) => (
    <div className="slots">
      {Array.from({ length: max }, (_, i) => {
        const id = ids[i];
        return id != null ? (
          <button key={i} type="button" className="slot filled" title={`Remove ${heroById.get(id)?.name ?? ""}`} onClick={() => onRemove(id)}>
            <HeroIcon hero={heroById.get(id)} size={36} />
          </button>
        ) : (
          <span key={i} className="slot" />
        );
      })}
    </div>
  );

  const hero = heroId != null ? heroById.get(heroId) : undefined;

  return (
    <>
      <PageHeader
        title="Builds"
        subtitle="Items by game phase, tuned to the enemy team and your teammates. Pick your hero, then click enemies and allies."
        actions={heroId != null && <CopyBuildButton heroId={heroId} enemyIds={enemyIds} filters={filters} />}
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
            <button
              type="button"
              className={`picker-target enemy${showGrid && mode === "enemy" ? " active" : ""}`}
              aria-expanded={showGrid && mode === "enemy"}
              onClick={() => choose("enemy")}
            >
              Enemies <span className="num muted">{enemyIds.length}/{MAX_TEAM}</span>
            </button>
            {slot(enemyIds, MAX_TEAM, (id) => setEnemyIds((l) => l.filter((x) => x !== id)))}
            <button
              type="button"
              className={`picker-target ally${showGrid && mode === "ally" ? " active" : ""}`}
              aria-expanded={showGrid && mode === "ally"}
              onClick={() => choose("ally")}
            >
              Allies <span className="num muted">{allyIds.length}/{MAX_TEAM - 1}</span>
            </button>
            {slot(allyIds, MAX_TEAM - 1, (id) => setAllyIds((l) => l.filter((x) => x !== id)))}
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
            <div className="hero-grid" role="listbox" aria-label={mode === "hero" ? "Pick your hero" : mode === "enemy" ? "Pick enemies" : "Pick allies"}>
              {sorted.map((h) => {
                const state = h.id === heroId ? "hero" : enemyIds.includes(h.id) ? "enemy" : allyIds.includes(h.id) ? "ally" : "";
                return (
                  <button
                    key={h.id}
                    type="button"
                    role="option"
                    className={`hero-pick ${state}`}
                    title={h.name}
                    aria-label={h.name}
                    aria-selected={state !== ""}
                    onClick={() => pick(h.id)}
                  >
                    <HeroIcon hero={h} size={38} />
                  </button>
                );
              })}
            </div>
          )}
          <div className="row between" style={{ alignItems: "flex-end", gap: 16 }}>
            <FilterBar filters={filters} onChange={setFilters} />
            {heroId != null && (
              <MatchupStrip heroId={heroId} enemyIds={enemyIds} allyIds={allyIds} filters={filters} heroById={heroById} size={30} />
            )}
          </div>
        </div>
      </Panel>

      {heroId == null ? (
        <Note>Pick your hero above. Enemies and allies are optional; with them the build adds counters and matchups.</Note>
      ) : (
        <>
          <BuildPanel heroId={heroId} enemyIds={enemyIds} allyIds={allyIds} filters={filters} heroById={heroById} />
          <Panel title="Skill order">
            <AbilityOrderView heroId={heroId} filters={filters} />
          </Panel>
        </>
      )}
    </>
  );
}
