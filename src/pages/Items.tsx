import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { FilterBar } from "../components/FilterBar";
import { TierBoard, ViewSwitch, type TierId } from "../components/TierBoard";
import { buyTime, Delta, Empty, ErrorNote, HeroIcon, ItemIcon, PageHeader, Panel, Sample, Skeleton, WinRate } from "../components/ui";
import type { Hero, Item, ItemStatsRow } from "../lib/api";
import { indexById, shopItems, useHeroes, useItems } from "../lib/assets";
import { itemStats } from "../lib/builds";
import { filterParams, useHeroStats, type Filters } from "../lib/filters";
import { compact, wilsonLower } from "../lib/format";

const SLOTS = [
  { id: "all", label: "All" },
  { id: "weapon", label: "Weapon" },
  { id: "vitality", label: "Vitality" },
  { id: "spirit", label: "Spirit" },
] as const;
type Slot = (typeof SLOTS)[number]["id"];

const TIERS = [
  { id: 0, label: "All" },
  { id: 1, label: "800" },
  { id: 2, label: "1.6k" },
  { id: 3, label: "3.2k" },
  { id: 4, label: "6.4k" },
] as const;

type SortKey = "score" | "delta" | "pick" | "buy";

/**
 * Item tiers by the win rate against items of the same price. The plain win rate would put
 * every 6,400 soul item on top, since whoever affords one is often ahead already.
 */
const ITEM_TIERS: { id: TierId; min: number; hint: string }[] = [
  { id: "S", min: 0.025, hint: "+2.5 or more" },
  { id: "A", min: 0.01, hint: "+1" },
  { id: "B", min: 0, hint: "+0" },
  { id: "C", min: -0.01, hint: "−1" },
  { id: "D", min: -0.025, hint: "−2.5" },
  { id: "F", min: -Infinity, hint: "below" },
];

function itemTier(delta: number): TierId {
  return ITEM_TIERS.find((t) => delta >= t.min)?.id ?? "F";
}

type ItemRow = {
  item: Item;
  wins: number;
  matches: number;
  winRate: number;
  /** Lower bound of the win rate: small samples don't top the list by luck. */
  score: number;
  /** Win rate minus the average of items that cost the same. */
  delta: number;
  pickRate: number;
  avgBuyS: number | null;
  sellRate: number | null;
};

/** Item win rates over all heroes. One request serves the whole table. */
function useItemTable(filters: Filters) {
  const items = useItems();
  const heroStats = useHeroStats(filters);
  const stats = useQuery({
    queryKey: ["item-meta", filters],
    queryFn: () => itemStats({ ...filterParams(filters), min_matches: 200 }),
  });

  const rows = useMemo<ItemRow[]>(() => {
    const itemById = indexById(shopItems(items.data));
    const known = (stats.data ?? []).filter((r) => itemById.has(r.item_id) && r.matches > 0);
    // Every player of every match once: the base for "bought in x% of games".
    const playerGames = (heroStats.data ?? []).reduce((sum, r) => sum + r.matches, 0);
    const tierAverage = new Map<number, number>();
    for (const tier of new Set(known.map((r) => itemById.get(r.item_id)?.item_tier ?? 0))) {
      const same = known.filter((r) => (itemById.get(r.item_id)?.item_tier ?? 0) === tier);
      const wins = same.reduce((sum, r) => sum + r.wins, 0);
      const total = same.reduce((sum, r) => sum + r.matches, 0);
      tierAverage.set(tier, total ? wins / total : 0.5);
    }
    return known.map((r) => {
      const item = itemById.get(r.item_id) as Item;
      const winRate = r.wins / r.matches;
      return {
        item,
        wins: r.wins,
        matches: r.matches,
        winRate,
        score: wilsonLower(r.wins, r.matches),
        delta: winRate - (tierAverage.get(item.item_tier ?? 0) ?? 0.5),
        pickRate: playerGames ? r.matches / playerGames : 0,
        avgBuyS: r.avg_buy_time_s ?? null,
        sellRate: r.sold != null ? r.sold / r.matches : null,
      };
    });
  }, [items.data, stats.data, heroStats.data]);

  return {
    rows,
    isPending: items.isPending || stats.isPending,
    error: items.error ?? stats.error,
  };
}

/**
 * Every item split by the hero that bought it. One answer serves every item's detail, so
 * clicking through the list costs no further requests.
 */
function useItemsByHero(filters: Filters) {
  return useQuery({
    queryKey: ["item-meta-heroes", filters],
    queryFn: () => itemStats({ ...filterParams(filters), bucket: "hero", min_matches: 20 }),
  });
}

export function ItemsPage({ filters, onFilters }: { filters: Filters; onFilters: (filters: Filters) => void }) {
  const heroes = useHeroes();
  const heroById = useMemo(() => indexById(heroes.data), [heroes.data]);
  const { rows, isPending, error } = useItemTable(filters);
  const [slot, setSlot] = useState<Slot>("all");
  const [tier, setTier] = useState<number>(0);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortKey>("score");
  const [selected, setSelected] = useState<number | null>(null);
  const [view, setView] = useState<"tiers" | "list">("tiers");

  const shownRows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const filtered = rows.filter(
      (r) =>
        (slot === "all" || r.item.item_slot_type === slot) &&
        (tier === 0 || r.item.item_tier === tier) &&
        (!needle || (r.item.name ?? "").toLowerCase().includes(needle)),
    );
    const by: Record<SortKey, (r: ItemRow) => number> = {
      score: (r) => -r.score,
      delta: (r) => -r.delta,
      pick: (r) => -r.pickRate,
      buy: (r) => r.avgBuyS ?? Infinity,
    };
    return filtered.sort((a, b) => by[sort](a) - by[sort](b));
  }, [rows, slot, tier, search, sort]);

  // An item the filters hide gives way to the first one still listed.
  const shown = shownRows.find((r) => r.item.id === selected) ?? shownRows[0];

  const head = (key: SortKey, label: string, title: string) => (
    <th className="n" aria-sort={sort === key ? "descending" : undefined}>
      <button type="button" className={`sort${sort === key ? " active" : ""}`} onClick={() => setSort(key)} title={title}>
        {label}
      </button>
    </th>
  );

  return (
    <>
      <PageHeader
        title="Items"
        subtitle="Item win rates over all heroes. Expensive items look strong because whoever affords them is often ahead already, so tiers compare each item with items of the same price."
        actions={<FilterBar filters={filters} onChange={onFilters} />}
      />

      <div className="item-filters">
        <div className="tabs" role="tablist" aria-label="Item slot">
          {SLOTS.map((s) => (
            <button key={s.id} type="button" role="tab" className="tab" aria-selected={slot === s.id} onClick={() => setSlot(s.id)}>
              {s.label}
            </button>
          ))}
        </div>
        <div className="tabs" role="tablist" aria-label="Item price">
          {TIERS.map((t) => (
            <button key={t.id} type="button" role="tab" className="tab" aria-selected={tier === t.id} onClick={() => setTier(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
        <input
          className="input item-search"
          type="search"
          placeholder="Search items"
          aria-label="Search items"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="grid-even meta-grid items-grid">
        <Panel
          title="Items"
          aside={
            <>
              {shownRows.length > 0 && <span>{shownRows.length} items</span>}
              <ViewSwitch view={view} onView={setView} />
            </>
          }
          flush
        >
          {isPending ? (
            <div style={{ padding: "8px 16px" }}>
              <Skeleton rows={10} height={30} />
            </div>
          ) : error ? (
            <div style={{ padding: "8px 16px" }}>
              <ErrorNote error={error} prefix="Item stats could not be loaded. " />
            </div>
          ) : shownRows.length === 0 ? (
            <div style={{ padding: "0 16px" }}>
              <Empty>{rows.length ? "No item matches these filters." : "No matches in this period and rank range. Widen the filters above."}</Empty>
            </div>
          ) : view === "tiers" ? (
            <TierBoard
              selected={shown?.item.id ?? null}
              onSelect={setSelected}
              tiers={ITEM_TIERS.map((t) => ({
                id: t.id,
                hint: t.hint,
                entries: shownRows
                  .filter((r) => itemTier(r.delta) === t.id)
                  .sort((a, b) => b.delta - a.delta)
                  .map((r) => ({
                    key: r.item.id,
                    label: `${r.item.name}: ${(r.winRate * 100).toFixed(1)}% win rate, ${r.delta >= 0 ? "+" : ""}${(r.delta * 100).toFixed(1)} vs. same price, bought in ${(r.pickRate * 100).toFixed(1)}% of games`,
                    icon: <ItemIcon item={r.item} size={38} />,
                    stat: <Delta value={r.delta} />,
                  })),
              }))}
            />
          ) : (
            <table className="item-table">
              <thead>
                <tr>
                  <th>Item</th>
                  {head("score", "Win rate", "Sorted by the lower bound of the win rate, so small samples don't top the list")}
                  {head("delta", "vs price", "Win rate compared with items of the same price")}
                  {head("pick", "Picked", "Share of players who bought it")}
                  <th className="n wide-only">
                    <button type="button" className={`sort${sort === "buy" ? " active" : ""}`} onClick={() => setSort("buy")} title="Average time of purchase, earliest first">
                      Bought at
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shownRows.map((r) => (
                  <tr
                    key={r.item.id}
                    className={`clickable${shown?.item.id === r.item.id ? " selected" : ""}`}
                    onClick={() => setSelected(r.item.id)}
                  >
                    <td>
                      <button type="button" className="link inline strong item-cell" onClick={() => setSelected(r.item.id)}>
                        <ItemIcon item={r.item} size={28} />
                        <span className="ellipsis">{r.item.name}</span>
                      </button>
                    </td>
                    <td className="n strong">
                      <WinRate rate={r.winRate} digits={1} />
                    </td>
                    <td className="n">
                      <Delta value={r.delta} />
                    </td>
                    <td className="n">{(r.pickRate * 100).toFixed(1)}%</td>
                    <td className="n muted wide-only">{buyTime(r.avgBuyS) || "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
        <div>{shown && <ItemDetail row={shown} filters={filters} heroById={heroById} />}</div>
      </div>
    </>
  );
}

type HeroRow = { hero: Hero; wins: number; matches: number; winRate: number; score: number; share: number };

function ItemDetail({ row, filters, heroById }: { row: ItemRow; filters: Filters; heroById: Map<number, Hero> }) {
  const byHero = useItemsByHero(filters);
  const heroStats = useHeroStats(filters);

  const heroRows = useMemo<HeroRow[]>(() => {
    const heroMatches = new Map((heroStats.data ?? []).map((r) => [r.hero_id, r.matches]));
    return (byHero.data ?? [])
      .filter((r: ItemStatsRow) => r.item_id === row.item.id && r.bucket != null && heroById.has(r.bucket) && r.matches > 0)
      .map((r) => ({
        hero: heroById.get(r.bucket as number) as Hero,
        wins: r.wins,
        matches: r.matches,
        winRate: r.wins / r.matches,
        score: wilsonLower(r.wins, r.matches),
        share: r.matches / (heroMatches.get(r.bucket as number) || r.matches),
      }));
  }, [byHero.data, heroStats.data, heroById, row.item.id]);

  // Small samples say little about a hero: rank only heroes with enough buys.
  const minMatches = Math.max(50, Math.round(row.matches / 400));
  const reliable = heroRows.filter((r) => r.matches >= minMatches);
  const mostBought = [...heroRows].sort((a, b) => b.share - a.share).slice(0, 6);
  const best = [...reliable].sort((a, b) => b.score - a.score).slice(0, 5);
  const worst = [...reliable].sort((a, b) => a.winRate - b.winRate).slice(0, 5);

  const line = (r: HeroRow, value: React.ReactNode) => (
    <div className="hero-line" key={r.hero.id}>
      <HeroIcon hero={r.hero} size={26} />
      <span className="ellipsis">{r.hero.name}</span>
      {value}
      <Sample n={r.matches} />
    </div>
  );

  return (
    <div className="stack meta-detail">
      <Panel
        title={
          <span className="inline">
            <ItemIcon item={row.item} size={36} />
            <span>{row.item.name}</span>
          </span>
        }
        aside={
          <span className="small muted num">
            {row.item.cost ? `${row.item.cost.toLocaleString("en-US")} souls` : ""}
            {row.item.item_slot_type ? ` · ${row.item.item_slot_type}` : ""}
          </span>
        }
      >
        <dl className="kv">
          <dt>Win rate</dt>
          <dd>
            <WinRate rate={row.winRate} digits={1} /> <span className="muted small">({<Delta value={row.delta} />} vs. same price)</span>
          </dd>
          <dt>Bought in</dt>
          <dd className="num">
            {(row.pickRate * 100).toFixed(1)}% of games · {compact(row.matches)} buys
          </dd>
          {row.avgBuyS != null && (
            <>
              <dt>Bought at</dt>
              <dd className="num">{buyTime(row.avgBuyS)} on average</dd>
            </>
          )}
          {row.sellRate != null && (
            <>
              <dt>Sold again</dt>
              <dd className="num">{(row.sellRate * 100).toFixed(0)}% of buys</dd>
            </>
          )}
        </dl>
      </Panel>

      <Panel title="Heroes">
        {byHero.isPending ? (
          <Skeleton rows={6} height={26} />
        ) : byHero.error ? (
          <ErrorNote error={byHero.error} prefix="Hero split could not be loaded. " />
        ) : heroRows.length === 0 ? (
          <Empty>No hero bought it often enough in this period.</Empty>
        ) : (
          <div className="stack">
            <div className="stack tight">
              <span className="label">Bought most by</span>
              {mostBought.map((r) => line(r, <span className="num small">{(r.share * 100).toFixed(0)}%</span>))}
            </div>
            <div className="stack tight">
              <span className="label">Wins most on</span>
              {best.map((r) => line(r, <WinRate rate={r.winRate} digits={1} />))}
            </div>
            <div className="stack tight">
              <span className="label">Wins least on</span>
              {worst.map((r) => line(r, <WinRate rate={r.winRate} digits={1} />))}
            </div>
            <p className="card-intro" style={{ margin: 0 }}>
              “Bought most by” is the share of that hero's games with the item. Win rates count heroes with at least{" "}
              {minMatches.toLocaleString("en-US")} buys.
            </p>
          </div>
        )}
      </Panel>
    </div>
  );
}
