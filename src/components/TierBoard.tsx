import type { ReactNode } from "react";

export const TIER_IDS = ["S", "A", "B", "C", "D", "F"] as const;
/** Below this many matches a tier entry is faded: its place leans on little evidence. */
export const FEW_TIER_MATCHES = 300;
export type TierId = (typeof TIER_IDS)[number];

export type TierEntry = {
  key: number;
  /** Shown as tooltip and read by screen readers. */
  label: string;
  icon: ReactNode;
  /** One short value under the icon, e.g. the win rate. */
  stat: ReactNode;
  /** Few matches behind it: the entry is faded, like a pairing with few matches. */
  few?: boolean;
};

/**
 * A tier list as rows S to F: the tier letter on the left, the entries of that tier as
 * icons beside it. Fits a whole hero pool on one screen where a table needs dozens of rows.
 */
export function TierBoard({
  tiers,
  selected,
  onSelect,
}: {
  tiers: { id: TierId; hint: string; entries: TierEntry[] }[];
  selected: number | null;
  onSelect: (key: number) => void;
}) {
  return (
    <div className="tier-board">
      {tiers.map((tier) => (
        <div key={tier.id} className={`tier-row tier-row-${tier.id}`}>
          <div className="tier-label" title={tier.hint}>
            <span className="tier-letter">{tier.id}</span>
            <span className="tier-hint">{tier.hint}</span>
          </div>
          <div className="tier-entries">
            {tier.entries.length === 0 ? (
              <span className="tier-empty">–</span>
            ) : (
              tier.entries.map((e) => (
                <button
                  key={e.key}
                  type="button"
                  className={e.few ? "tier-entry few" : "tier-entry"}
                  aria-pressed={selected === e.key}
                  aria-label={e.label}
                  title={e.label}
                  onClick={() => onSelect(e.key)}
                >
                  {e.icon}
                  <span className="tier-stat">{e.stat}</span>
                </button>
              ))
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Switch between the tier board and the sortable table. */
export function ViewSwitch({ view, onView }: { view: "tiers" | "list"; onView: (view: "tiers" | "list") => void }) {
  return (
    <div className="tabs" role="tablist" aria-label="View">
      <button type="button" role="tab" className="tab" aria-selected={view === "tiers"} onClick={() => onView("tiers")}>
        Tiers
      </button>
      <button type="button" role="tab" className="tab" aria-selected={view === "list"} onClick={() => onView("list")}>
        List
      </button>
    </div>
  );
}
