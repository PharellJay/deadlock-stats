import { useCallback, useRef, useState } from "react";
import type { Rank } from "../lib/api";
import { badgeParts, useRanks } from "../lib/assets";
import { useDismiss } from "../lib/dismiss";
import type { Filters } from "../lib/filters";
import { Icon } from "./ui";

/** "All ranks", "Phantom", "Phantom and up", "up to Oracle" or "Oracle to Phantom". */
function rankText({ minBadge, maxBadge }: Filters, ranks: Rank[]): string {
  const name = (badge: number | null) => ranks.find((r) => r.tier === badgeParts(badge)?.tier)?.name ?? null;
  const [from, to] = [name(minBadge), name(maxBadge)];
  if (from && to) return from === to ? from : `${from} to ${to}`;
  if (from) return `${from} and up`;
  return to ? `up to ${to}` : "All ranks";
}

/** Whose matches count: one button that says it, with the three choices behind it. */
export function FilterMenu({ filters, onChange }: { filters: Filters; onChange: (f: Filters) => void }) {
  const ranks = useRanks();
  const rankOptions = (ranks.data ?? []).filter((r) => r.tier > 0);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  return (
    <div className="filter-menu" ref={ref}>
      <button className="btn ghost tiny" type="button" aria-expanded={open} title="Whose matches count" onClick={() => setOpen(!open)}>
        <span className="ellipsis">
          {filters.days} days · {rankText(filters, rankOptions)}
        </span>
        <Icon name="down" size={13} />
      </button>
      {open && (
        <div className="popup filter-popup" role="group" aria-label="Whose matches count">
          <label className="field">
            Period
            <select className="select" value={filters.days} onChange={(e) => onChange({ ...filters, days: Number(e.target.value) })}>
              {[3, 7, 14, 30].map((d) => (
                <option key={d} value={d}>{d} days</option>
              ))}
            </select>
          </label>
          <label className="field">
            Rank from
            <select className="select" value={filters.minBadge ?? ""} onChange={(e) => onChange({ ...filters, minBadge: e.target.value ? Number(e.target.value) : null })}>
              <option value="">All</option>
              {rankOptions.map((r) => (
                <option key={r.tier} value={r.tier * 10 + 1}>{r.name}</option>
              ))}
            </select>
          </label>
          <label className="field">
            Rank to
            <select className="select" value={filters.maxBadge ?? ""} onChange={(e) => onChange({ ...filters, maxBadge: e.target.value ? Number(e.target.value) : null })}>
              <option value="">All</option>
              {rankOptions.map((r) => (
                <option key={r.tier} value={r.tier * 10 + 6}>{r.name}</option>
              ))}
            </select>
          </label>
        </div>
      )}
    </div>
  );
}
