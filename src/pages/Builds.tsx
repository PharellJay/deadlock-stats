import { useEffect, useMemo, useState } from "react";
import { BuildPanel, MatchupStrip } from "../components/BuildPanel";
import { FilterBar } from "../components/FilterBar";
import { AbilityOrderView, CopyBuildButton } from "../components/RecommendedBuild";
import { Empty, ErrorNote, HeroIcon, Icon, ItemIcon, Note, PageHeader, Panel, Skeleton, WinRate } from "../components/ui";
import { call } from "../lib/api";
import { indexById, shopItems, useHeroes, useItems } from "../lib/assets";
import { useCommunityBuilds } from "../lib/builds";
import { defaultFilters, type Filters } from "../lib/filters";
import { compact } from "../lib/format";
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
              className={`picker-target${mode === "hero" ? " active" : ""}`}
              aria-label={hero ? `Your hero: ${hero.name}` : "Your hero"}
              onClick={() => setMode("hero")}
            >
              {hero ? <HeroIcon hero={hero} size={30} /> : <span className="slot" style={{ width: 30, height: 30 }} />}
              {hero ? hero.name : "Your hero"}
            </button>
            <button type="button" className={`picker-target enemy${mode === "enemy" ? " active" : ""}`} onClick={() => setMode("enemy")}>
              Enemies <span className="num muted">{enemyIds.length}/{MAX_TEAM}</span>
            </button>
            {slot(enemyIds, MAX_TEAM, (id) => setEnemyIds((l) => l.filter((x) => x !== id)))}
            <button type="button" className={`picker-target ally${mode === "ally" ? " active" : ""}`} onClick={() => setMode("ally")}>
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
          </div>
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
          <CommunityBuilds heroId={heroId} />
        </>
      )}
    </>
  );
}

type BuildTab = "all" | "high-elo";

function CommunityBuilds({ heroId }: { heroId: number }) {
  const [tab, setTab] = useState<BuildTab>("all");
  const highElo = tab === "high-elo";
  const { builds, isPending, error } = useCommunityBuilds(heroId, highElo);
  const items = useItems();
  const itemById = useMemo(() => indexById(shopItems(items.data)), [items.data]);
  const [copied, setCopied] = useState<number | null>(null);

  const copy = async (id: number) => {
    try {
      await call("copy_text", { text: String(id) });
      setCopied(id);
      window.setTimeout(() => setCopied((c) => (c === id ? null : c)), 2000);
    } catch {
      setCopied(null);
    }
  };

  const tabs: { id: BuildTab; label: string }[] = [
    { id: "all", label: "Most successful" },
    { id: "high-elo", label: "High elo builds" },
  ];

  return (
    <Panel
      title="Community builds"
      aside={
        <div className="tabs" role="tablist" aria-label="Community builds">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className="tab"
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      }
      flush
    >
      <p className="card-intro" style={{ padding: "0 16px" }}>
        {highElo
          ? "Builds players from Phantom up had selected when the match started, last 30 days."
          : "Builds players had selected when the match started, all ranks, last 14 days."}{" "}
        Copy the ID and search it in game under <strong>Browse builds</strong>.
      </p>
      {isPending ? (
        <div style={{ padding: "0 16px 10px" }}>
          <Skeleton rows={3} height={58} />
        </div>
      ) : error ? (
        <div style={{ padding: "0 16px 10px" }}>
          <ErrorNote error={error} prefix="Community builds could not be loaded. " />
        </div>
      ) : builds.length === 0 ? (
        <div style={{ padding: "0 16px" }}>
          <Empty>{highElo ? "No build has enough high elo matches for this hero yet." : "No community build has enough matches yet."}</Empty>
        </div>
      ) : (
        builds.map((b) => (
          <div key={b.id} className="community-build">
            <div className="row between nowrap">
              <div className="stack tight" style={{ gap: 2, minWidth: 0 }}>
                <strong className="ellipsis">{b.name}</strong>
                <span className="small muted">
                  ID <span className="num">{b.id}</span> · <WinRate rate={b.wins / b.matches} digits={1} /> ·{" "}
                  <span className="num">{compact(b.matches)}</span> matches · <span className="num">{compact(b.players)}</span> players
                </span>
              </div>
              <button className="btn tiny" type="button" onClick={() => copy(b.id)}>
                <Icon name={copied === b.id ? "check" : "copy"} size={13} />
                {copied === b.id ? "Copied" : "Copy ID"}
              </button>
            </div>
            <div className="tiles-row">
              {b.itemIds
                .filter((id) => itemById.has(id))
                .slice(0, 24)
                .map((id) => (
                  <ItemIcon key={id} item={itemById.get(id)} size={26} />
                ))}
            </div>
          </div>
        ))
      )}
    </Panel>
  );
}
