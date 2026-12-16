import { useEffect, useMemo, useState } from "react";
import { BuildPanel } from "../components/BuildPanel";
import { FilterBar } from "../components/FilterBar";
import { AbilityOrderView, CopyBuildButton } from "../components/RecommendedBuild";
import { HeroIcon, ItemIcon, WinRate } from "../components/ui";
import { indexById, shopItems, useHeroes, useItems } from "../lib/assets";
import { useCommunityBuilds } from "../lib/builds";
import { defaultFilters, type Filters } from "../lib/filters";
import { compact, errorText } from "../lib/format";
import type { BuildPreset } from "./Live";

type Mode = "hero" | "enemy" | "ally";
const MAX_TEAM = 6;

export function BuildsPage({ preset }: { preset: BuildPreset | null }) {
  const heroes = useHeroes();
  const heroById = useMemo(() => indexById(heroes.data), [heroes.data]);
  const sorted = useMemo(() => (heroes.data ?? []).slice().sort((a, b) => a.name.localeCompare(b.name)), [heroes.data]);
  const [heroId, setHeroId] = useState<number | null>(preset?.heroId ?? null);
  const [enemyIds, setEnemyIds] = useState<number[]>(preset?.enemyIds ?? []);
  const [allyIds, setAllyIds] = useState<number[]>(preset?.allyIds.filter((id) => id !== preset.heroId) ?? []);
  const [mode, setMode] = useState<Mode>(preset ? "enemy" : "hero");
  const [filters, setFilters] = useState<Filters>(defaultFilters);

  useEffect(() => {
    if (!preset) return;
    setHeroId(preset.heroId);
    setEnemyIds(preset.enemyIds);
    setAllyIds(preset.allyIds.filter((id) => id !== preset.heroId));
  }, [preset]);

  const toggle = (list: number[], id: number) =>
    list.includes(id) ? list.filter((x) => x !== id) : list.length >= MAX_TEAM ? list : [...list, id];

  const pick = (id: number) => {
    if (mode === "hero") {
      setHeroId(id);
      setEnemyIds((l) => l.filter((x) => x !== id));
      setAllyIds((l) => l.filter((x) => x !== id));
      setMode("enemy");
    } else if (mode === "enemy") {
      setEnemyIds((l) => toggle(l, id));
    } else if (id !== heroId) {
      setAllyIds((l) => toggle(l, id));
    }
  };

  const slot = (ids: number[], max: number, onRemove: (id: number) => void) => (
    <div className="row" style={{ gap: 4 }}>
      {Array.from({ length: max }, (_, i) => {
        const id = ids[i];
        return id != null ? (
          <button key={i} type="button" className="slot filled" title="Remove" onClick={() => onRemove(id)}>
            <HeroIcon hero={heroById.get(id)} size={34} />
          </button>
        ) : (
          <span key={i} className="slot" />
        );
      })}
    </div>
  );

  return (
    <>
      <h1>Builds</h1>
      <p className="subtitle">
        Item recommendations by game phase, tuned to the enemy team and your teammates. Pick your hero first, then click enemies and
        allies.
      </p>

      <div className="card stack" style={{ marginBottom: 16, gap: 12 }}>
        <div className="picker-head">
          <button type="button" className={`picker-target${mode === "hero" ? " active" : ""}`} onClick={() => setMode("hero")}>
            <span className="muted small">Your hero</span>
            {heroId != null ? <HeroIcon hero={heroById.get(heroId)} size={34} /> : <span className="slot" />}
          </button>
          <button type="button" className={`picker-target${mode === "enemy" ? " active" : ""}`} onClick={() => setMode("enemy")}>
            <span className="muted small">Enemies ({enemyIds.length}/{MAX_TEAM})</span>
          </button>
          {slot(enemyIds, MAX_TEAM, (id) => setEnemyIds((l) => l.filter((x) => x !== id)))}
          <button type="button" className={`picker-target${mode === "ally" ? " active" : ""}`} onClick={() => setMode("ally")}>
            <span className="muted small">Allies ({allyIds.length}/{MAX_TEAM - 1})</span>
          </button>
          {slot(allyIds, MAX_TEAM - 1, (id) => setAllyIds((l) => l.filter((x) => x !== id)))}
          {(enemyIds.length > 0 || allyIds.length > 0) && (
            <button type="button" className="btn tiny" onClick={() => { setEnemyIds([]); setAllyIds([]); }}>
              Clear teams
            </button>
          )}
        </div>
        <div className="hero-grid" role="listbox" aria-label={mode === "hero" ? "Pick hero" : mode === "enemy" ? "Pick enemies" : "Pick allies"}>
          {sorted.map((h) => {
            const state = h.id === heroId ? "hero" : enemyIds.includes(h.id) ? "enemy" : allyIds.includes(h.id) ? "ally" : "";
            return (
              <button key={h.id} type="button" className={`hero-pick ${state}`} title={h.name} aria-selected={state !== ""} onClick={() => pick(h.id)}>
                <HeroIcon hero={h} size={40} />
              </button>
            );
          })}
        </div>
        <FilterBar filters={filters} onChange={setFilters} />
      </div>

      {heroId == null ? (
        <div className="card muted">Pick a hero above.</div>
      ) : (
        <div className="stack">
          <div className="paste-build">
            <CopyBuildButton heroId={heroId} enemyIds={enemyIds} filters={filters} />
            <span className="muted small">
              Lane, Mid game, Late game, Counter and Optional as one build. In Deadlock: shop (B) → Browse builds → Create new build →
              paste button → save.
            </span>
          </div>
          <BuildPanel heroId={heroId} enemyIds={enemyIds} allyIds={allyIds} filters={filters} heroById={heroById} />
          <div className="card">
            <h2>Skill order</h2>
            <AbilityOrderView heroId={heroId} filters={filters} />
          </div>
          <CommunityBuilds heroId={heroId} />
        </div>
      )}
    </>
  );
}

function CommunityBuilds({ heroId }: { heroId: number }) {
  const { builds, isPending, error } = useCommunityBuilds(heroId);
  const items = useItems();
  const itemById = useMemo(() => indexById(shopItems(items.data)), [items.data]);
  return (
    <div className="card">
      <h2>Most successful community builds (14 days)</h2>
      <p className="muted small" style={{ marginTop: -6 }}>
        Builds players had selected when the match started. Find them in game under Builds by name or ID.
      </p>
      {isPending ? (
        <p className="muted">Loading …</p>
      ) : error ? (
        <p className="notice error">{errorText(error)}</p>
      ) : builds.length === 0 ? (
        <p className="muted">No builds with enough matches.</p>
      ) : (
        <div className="stack" style={{ gap: 10 }}>
          {builds.map((b) => (
            <div key={b.id} className="community-build">
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span>
                  <strong>{b.name}</strong> <span className="muted small">ID {b.id}</span>
                </span>
                <span className="small muted">
                  <WinRate rate={b.wins / b.matches} digits={1} /> · {compact(b.matches)} matches · {compact(b.players)} players
                </span>
              </div>
              <div className="row" style={{ gap: 3 }}>
                {b.itemIds.filter((id) => itemById.has(id)).slice(0, 24).map((id) => (
                  <ItemIcon key={id} item={itemById.get(id)} size={26} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
