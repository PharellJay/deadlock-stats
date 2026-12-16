import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { CompactBuild } from "../components/RecommendedBuild";
import { HeroIcon } from "../components/ui";
import { heroByCodename, useHeroes } from "../lib/assets";
import { defaultFilters } from "../lib/filters";
import { isMatchPhase, useGameState, useLiveRoster } from "../lib/live";
import { RosterStatus, RosterView, rosterTeams } from "./RosterView";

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
  const { enemies } = rosterTeams(live, game?.localAccountId ?? null);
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
        <span className="hero-cell" data-tauri-drag-region style={{ gap: 6 }}>
          {myHero && <HeroIcon hero={heroById.get(myHero.id)} size={18} />}
          <strong data-tauri-drag-region>Deadlock Companion</strong>
        </span>
        <span className="row" style={{ gap: 2 }}>
          <button
            type="button"
            className={`icon-btn${onTop ? " on" : ""}`}
            title={onTop ? "Always on top (on)" : "Always on top (off)"}
            aria-pressed={onTop}
            onClick={toggleTop}
          >
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path d="M6 2h4l-.5 4 2.5 2v1H8.6L8 14l-.6-5H4V8l2.5-2z" fill="currentColor" />
            </svg>
          </button>
          <button type="button" className="icon-btn" title="Close overlay" onClick={() => getCurrentWindow().close()}>
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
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
          <p className="muted small" style={{ margin: 0 }}>No match running. Both teams show up here once one starts.</p>
        )}
      </div>
    </div>
  );
}
