import { useRanks } from "../lib/assets";
import type { Filters } from "../lib/filters";

export function FilterBar({ filters, onChange }: { filters: Filters; onChange: (f: Filters) => void }) {
  const ranks = useRanks();
  const rankOptions = (ranks.data ?? []).filter((r) => r.tier > 0);
  return (
    <div className="filters">
      <label className="field">
        Period
        <select className="select" value={filters.days} onChange={(e) => onChange({ ...filters, days: Number(e.target.value) })}>
          {[3, 7, 14, 30].map((d) => (
            <option key={d} value={d}>last {d} days</option>
          ))}
        </select>
      </label>
      <label className="field">
        Rank from
        <select
          className="select"
          value={filters.minBadge ?? ""}
          onChange={(e) => onChange({ ...filters, minBadge: e.target.value ? Number(e.target.value) : null })}
        >
          <option value="">all</option>
          {rankOptions.map((r) => (
            <option key={r.tier} value={r.tier * 10 + 1}>{r.name}</option>
          ))}
        </select>
      </label>
      <label className="field">
        to
        <select
          className="select"
          value={filters.maxBadge ?? ""}
          onChange={(e) => onChange({ ...filters, maxBadge: e.target.value ? Number(e.target.value) : null })}
        >
          <option value="">all</option>
          {rankOptions.map((r) => (
            <option key={r.tier} value={r.tier * 10 + 6}>{r.name}</option>
          ))}
        </select>
      </label>
    </div>
  );
}
