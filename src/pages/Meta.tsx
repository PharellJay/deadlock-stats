import { useMemo, useState } from "react";
import { FilterBar } from "../components/FilterBar";
import { Empty, ErrorNote, HeroIcon, ItemIcon, PageHeader, Panel, Sample, Skeleton, WinRate } from "../components/ui";
import { type Hero } from "../lib/api";
import { indexById, useHeroes } from "../lib/assets";
import { usePhaseBuild } from "../lib/builds";
import { defaultFilters, useCounters, useHeroStats, useSynergies, type Filters } from "../lib/filters";
import { compact, pct, wilsonLower } from "../lib/format";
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


  const shown = selected ?? rows[0]?.hero_id ?? null;

  return (
    <>
      <PageHeader
        title="Meta"
        subtitle="Heroes ranked by the lower bound of their win rate, so small samples don't top the list by luck."
        actions={<FilterBar filters={filters} onChange={setFilters} />}
      />

      <div className="grid-even meta-grid">
        <Panel title="Tier list" aside={rows.length > 0 && <span>{rows.length} heroes</span>} flush>
          {stats.isPending || heroes.isPending ? (
            <div style={{ padding: "8px 16px" }}>
              <Skeleton rows={10} height={30} />
            </div>
          ) : stats.error || heroes.error ? (
            <div style={{ padding: "8px 16px" }}>
              <ErrorNote error={stats.error ?? heroes.error} prefix="Hero stats could not be loaded. " />
            </div>
          ) : rows.length === 0 ? (
            <div style={{ padding: "0 16px" }}>
              <Empty>No matches in this period and rank range. Widen the filters above.</Empty>
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Tier</th>
                  <th>Hero</th>
                  <th className="n">Win rate</th>
                  <th className="n">Pick rate</th>
                  <th className="n wide-only">Matches</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.hero_id}
                    className={`clickable${shown === r.hero_id ? " selected" : ""}`}
                    onClick={() => setSelected(r.hero_id)}
                  >
                    <td>
                      <span className={`tier tier-${tierOf(r.score)}`}>{tierOf(r.score)}</span>
                    </td>
                    <td>
                      <button type="button" className="link inline strong" onClick={() => setSelected(r.hero_id)}>
                        <HeroIcon hero={r.hero} size={30} />
                        {r.hero.name}
                      </button>
                    </td>
                    <td className={`n strong ${r.wins / r.matches >= 0.5 ? "good" : "bad"}`}>{pct(r.wins, r.matches)}</td>
                    <td className="n">{(r.pickRate * 100).toFixed(1)}%</td>
                    <td className="n muted wide-only">{compact(r.matches)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
        <div>
          {shown != null && <HeroDetail heroId={shown} filters={filters} heroById={heroById} onOpenBuilds={onOpenBuilds} />}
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

  const heroLine = (id: number, rate: number, n: number) => {
    const h = heroById.get(id);
    return (
      <div className="hero-line" key={id}>
        <HeroIcon hero={h} size={26} />
        <span className="ellipsis">{h?.name ?? id}</span>
        <WinRate rate={rate} digits={1} />
        <Sample n={n} />
      </div>
    );
  };

  return (
    <div className="stack meta-detail">
      <Panel
        title={
          <>
            <HeroIcon hero={hero} size={36} />
            {hero?.name}
          </>
        }
        aside={
          <button className="btn tiny" type="button" onClick={() => onOpenBuilds({ heroId, enemyIds: [], allyIds: [] })}>
            Full build
          </button>
        }
      >
        <span className="label">Core items by phase</span>
        {build.isPending ? (
          <Skeleton rows={3} height={32} />
        ) : build.error ? (
          <ErrorNote error={build.error} prefix="Items could not be loaded. " />
        ) : (
          <div className="stack tight" style={{ marginTop: 8 }}>
            {build.phases.map(({ phase, core }) => (
              <div key={phase.id} className="row nowrap" style={{ gap: 4 }}>
                <span className="phase-label">
                  <strong>{phase.label}</strong>
                  <span>{phase.range}</span>
                </span>
                {core.map((r) => (
                  <ItemIcon key={r.item.id} item={r.item} size={32} />
                ))}
              </div>
            ))}
          </div>
        )}
      </Panel>

      <Panel title="Matchups">
        {counters.isPending ? (
          <Skeleton rows={5} height={26} />
        ) : counters.error ? (
          <ErrorNote error={counters.error} prefix="Matchups could not be loaded. " />
        ) : (
          <div className="grid-even">
            <div className="stack tight">
              <span className="label">Hard against</span>
              {matchups.hardest.map((r) => heroLine(r.enemy_hero_id, r.rate, r.matches_played))}
            </div>
            <div className="stack tight">
              <span className="label">Easy against</span>
              {matchups.easiest.map((r) => heroLine(r.enemy_hero_id, r.rate, r.matches_played))}
            </div>
          </div>
        )}
      </Panel>

      <Panel title="Best teammates">
        {synergies.isPending ? (
          <Skeleton rows={5} height={26} />
        ) : synergies.error ? (
          <ErrorNote error={synergies.error} prefix="Teammates could not be loaded. " />
        ) : (
          <div className="stack tight">{partners.map((r) => heroLine(r.other, r.rate, r.n))}</div>
        )}
      </Panel>
    </div>
  );
}
