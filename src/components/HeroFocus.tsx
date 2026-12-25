import type { z } from "zod";
import type { playerHeroStatsSchema } from "../lib/api";
import { kda } from "../lib/format";
import { WinRate } from "./ui";

/** A player's numbers on one hero, from the hero stats the profile already loaded. */
export function HeroFocus({ stats }: { stats: z.infer<typeof playerHeroStatsSchema> }) {
  const n = (key: string) => {
    const v = (stats as Record<string, unknown>)[key];
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  };
  const games = stats.matches_played;
  const fixed = (v: number | null, digits = 0) => (v == null ? "–" : v.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits }));
  const share = (v: number | null) => (v == null ? "–" : `${(v * 100).toFixed(1)}%`);
  const cells: [string, React.ReactNode][] = [
    ["Win rate", <WinRate rate={stats.wins / Math.max(1, games)} digits={1} />],
    ["KDA", kda(stats)],
    ["Souls / min", fixed(n("networth_per_min"))],
    ["Damage / min", fixed(n("damage_per_min"))],
    ["Last hits / min", fixed(n("last_hits_per_min"), 1)],
    ["Accuracy", share(n("accuracy"))],
    ["Crit shots", share(n("crit_shot_rate"))],
    ["Deaths / match", fixed(stats.deaths / Math.max(1, games), 1)],
  ];
  return (
    <div className="hero-focus">
      {cells.map(([label, value]) => (
        <div key={label} className="hero-focus-cell">
          <span className="num strong">{value}</span>
          <span className="small muted">{label}</span>
        </div>
      ))}
    </div>
  );
}
