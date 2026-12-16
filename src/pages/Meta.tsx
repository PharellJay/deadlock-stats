import { useMemo, useState } from "react";
import { FilterBar } from "../components/FilterBar";
import { HeroIcon, ItemIcon } from "../components/ui";
import { type Hero } from "../lib/api";
import { indexById, useHeroes } from "../lib/assets";
import { usePhaseBuild } from "../lib/builds";
import { defaultFilters, useCounters, useHeroStats, useSynergies, type Filters } from "../lib/filters";
import { compact, errorText, pct, wilsonLower } from "../lib/format";
import type { BuildPreset } from "./Live";

function tierOf(score: number): "S" | "A" | "B" | "C" | "D" {
  if (score >= 0.53) return "S";
  if (score >= 0.51) return "A";
  if (score >= 0.49) return "B";
  if (score >= 0.47) return "C";
  return "D";
}

export function MetaPage({ onOpenBuilds }: { onOpenBuilds: (preset: BuildPreset) => void }) {
  const [filters, setFilters] = useState<Filters>(defaultFilters);
  const [selected, setSelected] = useState<number | null>(null);
  const heroes = useHeroes();
  const heroById = useMemo(() => indexById(heroes.data), [heroes.data]);
  const stats = useHeroStats(filters);

  const rows = useMemo(() => {
    const data = (stats.data ?? []).filter((r) => heroById.has(r.hero_id) && r.matches > 0);
    const totalPicks = data.reduce((sum, r) => sum + r.matches, 0);
    const totalMatches = totalPicks / 12;
    return data
      .map((r) => {
        const score = wilsonLower(r.wins, r.matches);
        return { ...r, hero: heroById.get(r.hero_id) as Hero, score, pickRate: totalMatches ? r.matches / totalMatches : 0 };
      })
      .sort((a, b) => b.score - a.score);
  }, [stats.data, heroById]);


  return (
    <>
      <h1>Meta</h1>
      <p className="subtitle">Hero tier list by win rate, sorted by Wilson lower bound. Click a hero for items, counters and synergies.</p>

      <div style={{ marginBottom: 16 }}>
        <FilterBar filters={filters} onChange={setFilters} />
      </div>

      <div className="grid-2">
        <div className="card">
          {stats.isPending || heroes.isPending ? (
            <p className="muted">Loading hero stats …</p>
          ) : stats.error || heroes.error ? (
            <p className="notice error">{errorText(stats.error ?? heroes.error)}</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Tier</th>
                  <th>Hero</th>
                  <th className="num">Win rate</th>
                  <th className="num">Pick rate</th>
                  <th className="num">Matches</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.hero_id}
                    className={`clickable${selected === r.hero_id ? " selected" : ""}`}
                    onClick={() => setSelected(r.hero_id)}
                  >
                    <td><span className={`tier tier-${tierOf(r.score)}`}>{tierOf(r.score)}</span></td>
                    <td>
                      <div className="hero-cell">
                        {r.hero.images.icon_image_small && <img className="hero-icon" src={r.hero.images.icon_image_small} alt="" />}
                        {r.hero.name}
                      </div>
                    </td>
                    <td className={`num ${r.wins / r.matches >= 0.5 ? "good" : "bad"}`}>{pct(r.wins, r.matches)}</td>
                    <td className="num">{(r.pickRate * 100).toFixed(1)}%</td>
                    <td className="num">{compact(r.matches)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div>
          {selected == null ? (
            <div className="card muted">Pick a hero on the left.</div>
          ) : (
            <HeroDetail heroId={selected} filters={filters} heroById={heroById} onOpenBuilds={onOpenBuilds} />
          )}
        </div>
      </div>
    </>
  );
}

function HeroDetail({
  heroId,
  filters,
  heroById,
  onOpenBuilds,
}: {
  heroId: number;
  filters: Filters;
  heroById: Map<number, Hero>;
  onOpenBuilds: (preset: BuildPreset) => void;
}) {
  const hero = heroById.get(heroId);
  const build = usePhaseBuild(heroId, filters);
  const counters = useCounters(filters);
  const synergies = useSynergies(filters);

  const matchups = useMemo(() => {
    const rows = (counters.data ?? []).filter((r) => r.hero_id === heroId && heroById.has(r.enemy_hero_id));
    const sorted = rows.map((r) => ({ ...r, rate: r.wins / r.matches_played })).sort((a, b) => a.rate - b.rate);
    return { hardest: sorted.slice(0, 5), easiest: sorted.slice(-5).reverse() };
  }, [counters.data, heroId, heroById]);

  const partners = useMemo(() => {
    return (synergies.data ?? [])
      .filter((r) => (r.hero_id1 === heroId || r.hero_id2 === heroId) && r.matches_played > 0)
      .map((r) => ({ other: r.hero_id1 === heroId ? r.hero_id2 : r.hero_id1, rate: r.wins / r.matches_played, n: r.matches_played }))
      .filter((r) => heroById.has(r.other))
      .sort((a, b) => b.rate - a.rate)
      .slice(0, 5);
  }, [synergies.data, heroId, heroById]);

  const heroLine = (id: number, value: string, cls: string) => {
    const h = heroById.get(id);
    return (
      <div className="row" key={id} style={{ justifyContent: "space-between" }}>
        <div className="hero-cell">
          <HeroIcon hero={h} />
          {h?.name ?? id}
        </div>
        <span className={`tabular ${cls}`}>{value}</span>
      </div>
    );
  };

  return (
    <div className="stack">
      <div className="card">
        <div className="hero-cell">
          {hero?.images.icon_image_small && <img className="hero-icon lg" src={hero.images.icon_image_small} alt="" />}
          <div>
            <h2 style={{ margin: 0 }}>{hero?.name}</h2>
            <span className="muted small">{hero?.hero_type}</span>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="row" style={{ justifyContent: "space-between", marginBottom: 10 }}>
          <h2 style={{ margin: 0 }}>Core items by phase</h2>
          <button className="btn tiny" type="button" onClick={() => onOpenBuilds({ heroId, enemyIds: [], allyIds: [] })}>
            Full build
          </button>
        </div>
        {build.isPending ? (
          <p className="muted">Loading …</p>
        ) : build.error ? (
          <p className="notice error">{errorText(build.error)}</p>
        ) : (
          <div className="stack" style={{ gap: 8 }}>
            {build.phases.map(({ phase, core }) => (
              <div key={phase.id} className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
                <span className="muted small" style={{ width: 92, flex: "none" }}>
                  {phase.label} <span className="small">{phase.range}</span>
                </span>
                {core.map((r) => (
                  <ItemIcon key={r.item.id} item={r.item} size={32} />
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <h2>Matchups</h2>
        {counters.isPending ? (
          <p className="muted">Loading …</p>
        ) : counters.error ? (
          <p className="notice error">{errorText(counters.error)}</p>
        ) : (
          <div className="grid-2" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <div className="stack" style={{ gap: 6 }}>
              <span className="muted small">Hard against</span>
              {matchups.hardest.map((r) => heroLine(r.enemy_hero_id, pct(r.wins, r.matches_played), "bad"))}
            </div>
            <div className="stack" style={{ gap: 6 }}>
              <span className="muted small">Easy against</span>
              {matchups.easiest.map((r) => heroLine(r.enemy_hero_id, pct(r.wins, r.matches_played), "good"))}
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <h2>Best teammates</h2>
        {synergies.isPending ? (
          <p className="muted">Loading …</p>
        ) : synergies.error ? (
          <p className="notice error">{errorText(synergies.error)}</p>
        ) : (
          <div className="stack" style={{ gap: 6 }}>
            {partners.map((r) => heroLine(r.other, pct(r.rate * r.n, r.n), r.rate >= 0.5 ? "good" : "bad"))}
          </div>
        )}
      </div>
    </div>
  );
}
