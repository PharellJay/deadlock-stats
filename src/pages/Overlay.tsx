import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { call, type SettingsView } from "../lib/api";
import { CompactBuild } from "../components/RecommendedBuild";
import { HeroIcon, Icon, LogoMark } from "../components/ui";
import { useCurrentHero } from "../lib/assets";
import { defaultFilters } from "../lib/filters";
import { useMatchTeams } from "../lib/enemies";
import { expectedPlayers, isMatchPhase, useGameState, useLiveRoster } from "../lib/live";
import { RosterStatus, RosterView } from "./RosterView";

const WIDTH = 400;

/** Listens to an event the Rust side sends to this window. */
function useOverlayEvent<T>(event: string, handle: (payload: T) => void) {
  const latest = useRef(handle);
  latest.current = handle;
  useEffect(() => {
    const stop = listen<T>(event, (e) => latest.current(e.payload));
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, [event]);
}

/**
 * Borderless always-on-top window over the game (borderless windowed mode only). It never
 * takes focus, so clicking it does not throttle the game, except in the cursor mode, which
 * the cursor hotkey turns on to free the mouse. The fold hotkey folds it down to its title
 * bar. The window grows and shrinks with its content, so nothing ever needs scrolling.
 */
export function OverlayPage() {
  const game = useGameState();
  const live = useLiveRoster();
  const [onTop, setOnTop] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  const myHero = useCurrentHero(game);
  const inMatch = isMatchPhase(game);
  const { enemies } = useMatchTeams(game);
  const expected = expectedPlayers(game);
  const [folded, setFolded] = useState(false);
  const [cursorFree, setCursorFree] = useState(false);
  const [keys, setKeys] = useState<{ fold: string; cursor: string }>({ fold: "", cursor: "" });

  useEffect(() => {
    call<SettingsView>("get_settings")
      .then((v) => setKeys({ fold: v.hotkeyOverlay, cursor: v.hotkeyCursor }))
      .catch(() => {});
  }, []);
  useOverlayEvent<null>("overlay-fold", () => setFolded((f) => !f));
  useOverlayEvent<boolean>("overlay-cursor", setCursorFree);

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
          {myHero ? <HeroIcon hero={myHero} size={18} /> : <LogoMark size={16} />}
          <span data-tauri-drag-region>{myHero ? `Statlock · ${myHero.name}` : "Statlock"}</span>
        </span>
        <span className="row nowrap" style={{ gap: 2 }}>
          {folded && keys.fold && <span className="muted small overlay-key">{keys.fold}</span>}
          <button
            type="button"
            className="icon-btn"
            title={`${folded ? "Unfold" : "Fold"} the overlay${keys.fold ? ` (${keys.fold})` : ""}`}
            aria-pressed={folded}
            onClick={() => setFolded((f) => !f)}
          >
            <Icon name={folded ? "maximize" : "minimize"} size={14} />
          </button>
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
      {!folded && <div className="overlay-body">
        {cursorFree && (
          <div className="note info" role="status">
            <Icon name="info" size={15} />
            <span>
              Cursor is free. Press <strong>{keys.cursor || "the cursor hotkey"}</strong> or click into the game to play on.
            </span>
          </div>
        )}
        {inMatch ? (
          <>
            <RosterStatus live={live} expected={expected} />
            <RosterView game={game} live={live} compact />
            {myHero && <CompactBuild heroId={myHero.id} enemyIds={enemies} filters={defaultFilters} />}
          </>
        ) : (
          <p className="muted small" style={{ margin: 0 }}>No match running. Both teams and your build show up here once one starts.</p>
        )}
      </div>}
    </div>
  );
}
