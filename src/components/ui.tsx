import type { Hero, Item, Rank } from "../lib/api";
import { call } from "../lib/api";
import { rankImage, rankLabel } from "../lib/assets";
import { duration } from "../lib/format";

export function HeroIcon({ hero, size = 28, title }: { hero: Hero | undefined; size?: number; title?: string }) {
  const src = hero?.images.icon_image_small ?? undefined;
  return src ? (
    <img className="hero-icon" style={{ width: size, height: size }} src={src} alt={hero?.name ?? ""} title={title ?? hero?.name} />
  ) : (
    <span className="hero-icon" style={{ width: size, height: size }} />
  );
}

/** Tall hero portrait as used in the in-game scoreboard. */
export function HeroPortrait({ hero, height = 52 }: { hero: Hero | undefined; height?: number }) {
  const src = hero?.images.icon_hero_card ?? hero?.images.icon_image_small ?? undefined;
  return src ? (
    <img className="hero-portrait" style={{ height, width: Math.round(height * 0.78) }} src={src} alt={hero?.name ?? ""} title={hero?.name} />
  ) : (
    <span className="hero-portrait" style={{ height, width: Math.round(height * 0.78) }} />
  );
}

export function ItemIcon({ item, size = 34, children }: { item: Item | undefined; size?: number; children?: React.ReactNode }) {
  const slot = item?.item_slot_type ?? "none";
  const title = item ? `${item.name ?? ""}${item.cost ? ` · ${item.cost} Souls` : ""}` : "";
  return (
    <span className={`item-tile slot-${slot}`} style={{ width: size, height: size }} title={title}>
      {(item?.image ?? item?.shop_image) && <img src={item?.image ?? item?.shop_image ?? ""} alt={item?.name ?? ""} />}
      {children}
    </span>
  );
}

export function RankBadge({ ranks, badge, size = 26, label }: { ranks: Rank[] | undefined; badge: number | null | undefined; size?: number; label?: boolean }) {
  const src = rankImage(ranks, badge);
  const text = rankLabel(ranks, badge);
  return (
    <span className="hero-cell" title={text}>
      {src ? <img className="rank-icon" style={{ width: size, height: size }} src={src} alt="" /> : <span className="rank-icon empty" style={{ width: size, height: size }} />}
      {label && <span>{text}</span>}
    </span>
  );
}

export function SteamButton({ accountId, label = "Steam" }: { accountId: number; label?: string }) {
  return (
    <button
      type="button"
      className="btn tiny"
      title="Open Steam profile in the browser"
      onClick={(e) => {
        e.stopPropagation();
        call("open_steam_profile", { accountId }).catch(() => {});
      }}
    >
      {label}
    </button>
  );
}

export function ProfileButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="btn tiny"
      title="Open profile in the app"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      Profile
    </button>
  );
}

export function WinRate({ rate, digits = 0 }: { rate: number | null | undefined; digits?: number }) {
  if (rate == null || Number.isNaN(rate)) return <span className="muted">–</span>;
  return <span className={`tabular ${rate >= 0.5 ? "good" : "bad"}`}>{(rate * 100).toFixed(digits)}%</span>;
}

export function Delta({ value }: { value: number }) {
  const pp = value * 100;
  return <span className={`tabular small ${pp >= 0 ? "good" : "bad"}`}>{pp >= 0 ? "+" : "−"}{Math.abs(pp).toFixed(1)}</span>;
}

export function buyTime(seconds: number | null | undefined): string {
  return seconds == null ? "" : `avg ${duration(seconds)}`;
}
