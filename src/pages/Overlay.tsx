import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { CompactBuild } from "../components/RecommendedBuild";
import { HeroIcon, Icon, LogoMark } from "../components/ui";
import { heroByCodename, useHeroes } from "../lib/assets";
import { defaultFilters } from "../lib/filters";
import { useMatchTeams } from "../lib/enemies";
import { isMatchPhase, useGameState, useLiveRoster } from "../lib/live";
import { RosterStatus, RosterView } from "./RosterView";

const WIDTH = 400;

/**
 * Borderless always-on-top window over the game (borderless windowed mode only). It never
 * takes focus, so clicking it does not throttle the game. The window grows and shrinks
 * with its content, so nothing ever needs scrolling.
 */
export function OverlayPage() {
  const game = useGameState();
  const live = useLiveRoster();
  const heroes = useHeroes();
  const [onTop, setOnTop] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  const heroById = useMemo(() => new Map((heroes.data ?? []).map((h) => [h.id, h])), [heroes.data]);
  const myHero = heroByCodename(heroes.data, game?.heroKey ?? null);
  const inMatch = isMatchPhase(game);
  const { enemies } = useMatchTeams(game);
  const expected = game?.matchMode === "StreetBrawl" ? 8 : 12;

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const win = getCurrentWindow();
    let last = 0;
    const fit = () => {
      const height = Math.ceil(el.getBoundingClientRect().height);
      if (Math.abs(height - last) < 2) return;
      last = height;
      win.setSize(new LogicalSize(WIDTH, Math.min(height, 1000))).catch(() => {});
    };
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    fit();
    return () => observer.disconnect();
  }, []);

  const toggleTop = async () => {
    const next = !onTop;
    await getCurrentWindow().setAlwaysOnTop(next);
    setOnTop(next);
  };

  return (
    <div className="overlay" ref={root}>
      <header className="overlay-bar" data-tauri-drag-region>
        <span className="inline" data-tauri-drag-region>
          {myHero ? <HeroIcon hero={heroById.get(myHero.id)} size={18} /> : <LogoMark size={16} />}
          <span data-tauri-drag-region>{myHero ? `Statlock · ${myHero.name}` : "Statlock"}</span>
        </span>
        <span className="row nowrap" style={{ gap: 2 }}>
          <button
            type="button"
            className={`icon-btn${onTop ? " on" : ""}`}
            title={onTop ? "Always on top (on)" : "Always on top (off)"}
            aria-pressed={onTop}
            onClick={toggleTop}
          >
            <Icon name="pin" size={14} />
          </button>
          <button type="button" className="icon-btn" title="Close overlay" onClick={() => getCurrentWindow().close()}>
            <Icon name="close" size={14} />
          </button>
        </span>
      </header>
      <div className="overlay-body">
        {inMatch ? (
          <>
            <RosterStatus live={live} expected={expected} />
            <RosterView game={game} live={live} compact />
            {myHero && <CompactBuild heroId={myHero.id} enemyIds={enemies} filters={defaultFilters} />}
          </>
        ) : (
          <p className="muted small" style={{ margin: 0 }}>No match running. Both teams and your build show up here once one starts.</p>
        )}
      </div>
    </div>
  );
}
