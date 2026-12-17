import { useEffect, useState } from "react";
import { call, type LaunchStatus, type SettingsView } from "../lib/api";
import { ErrorNote, Note, PageHeader, Panel } from "../components/ui";
import { errorText } from "../lib/format";

const modTag: Record<SettingsView["buildMod"]["state"], { text: string; cls: string }> = {
  noGame: { text: "game not found", cls: "missing" },
  notInstalled: { text: "not installed", cls: "" },
  installed: { text: "installed", cls: "ok" },
  outdated: { text: "update available", cls: "missing" },
};

export type PanelProps = {
  view: SettingsView | null;
  onView: (v: SettingsView) => void;
  onError: (e: string | null) => void;
};

/** Runs a settings command and hands the new view on; errors go to onError. */
function useRun({ onView, onError }: PanelProps) {
  const [busy, setBusy] = useState(false);
  const run = async (command: string, args?: Record<string, unknown>) => {
    setBusy(true);
    onError(null);
    try {
      onView(await call<SettingsView>(command, args));
    } catch (e) {
      onError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

export function BuildLoaderPanel(props: PanelProps) {
  const { view } = props;
  const { busy, run } = useRun(props);
  const mod = view?.buildMod;
  const installed = mod?.state === "installed" || mod?.state === "outdated";
  const tag = mod ? modTag[mod.state] : null;
  return (
    <Panel title="Load builds in game" aside={tag && <span className={`tag ${tag.cls}`}>{tag.text}</span>}>
      <div className="stack">
        <p className="card-intro" style={{ margin: 0 }}>
          A small mod that adds a <strong>Load Statlock build</strong> button to the shop in Deadlock. It loads the build Statlock picked
          for your match into your Statlock build for that hero. Older Statlock builds of the hero are deleted, so each hero keeps one.
        </p>
        <div className="row">
          {mod?.state !== "installed" && (
            <button className="btn primary" type="button" disabled={busy || !mod || mod.state === "noGame"} onClick={() => run("install_build_mod")}>
              {mod?.state === "outdated" ? "Update mod" : "Install mod"}
            </button>
          )}
          {installed && (
            <button className="btn" type="button" disabled={busy} onClick={() => run("remove_build_mod")}>
              Remove mod
            </button>
          )}
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          Writes one file{mod?.file ? <>, <code>{mod.file}</code>,</> : ""} to <code>game/citadel/addons</code>. Deadlock picks it up the
          next time it starts. To update or remove it, close Deadlock first.
        </p>
        <label className="check">
          <input
            type="checkbox"
            checked={view?.autoLoad ?? true}
            disabled={!view || !installed || busy}
            onChange={(e) => run("set_auto_load", { enabled: e.target.checked })}
          />
          <span>
            Load the build automatically in every match
            <span className="muted small" style={{ display: "block" }}>
              When you open the shop, the mod loads the build against the enemy team. It reads the enemy heroes from the game's
              top bar at match start, so the counters are in before your first purchase; if the shop opens before the build is
              ready, it waits a few seconds and says so next to its button. The game only takes builds from the clipboard, so
              Statlock borrows it for about a second and then puts back what you had copied.
            </span>
          </span>
        </label>
      </div>
    </Panel>
  );
}

export function GameFolderPanel(props: PanelProps) {
  const { view } = props;
  const { run } = useRun(props);
  const [path, setPath] = useState(view?.gamePath ?? "");
  useEffect(() => setPath(view?.gamePath ?? ""), [view?.gamePath]);

  return (
    <Panel
      title="Game folder"
      aside={view && <span className={`tag ${view.effectiveGamePath ? "ok" : "missing"}`}>{view.effectiveGamePath ? "found" : "not found"}</span>}
    >
      <div className="stack">
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            run("set_game_path", { path });
          }}
        >
          <input
            className="input wide"
            value={path}
            onChange={(e) => setPath(e.target.value)}
            placeholder={view?.detectedGamePath ?? "…\\steamapps\\common\\Deadlock"}
            aria-label="Game folder"
          />
          <button className="btn primary" type="submit" disabled={!path.trim()}>
            Save
          </button>
          <button className="btn" type="button" onClick={() => run("set_game_path", { path: null })}>
            Detect automatically
          </button>
        </form>
        {view && (
          <dl className="kv">
            <dt>Detected</dt>
            <dd>{view.detectedGamePath ?? "not found"}</dd>
            <dt>In use</dt>
            <dd>{view.effectiveGamePath ?? "–"}</dd>
            <dt>console.log</dt>
            <dd>
              {view.consoleLogPath ?? "–"}{" "}
              {view.consoleLogPath && (
                <span className={`tag ${view.consoleLogExists ? "ok" : "missing"}`}>{view.consoleLogExists ? "found" : "missing"}</span>
              )}
            </dd>
          </dl>
        )}
      </div>
    </Panel>
  );
}

export function CondebugPanel({ view }: { view: SettingsView | null }) {
  const [status, setStatus] = useState<LaunchStatus | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = () => call<LaunchStatus>("get_launch_options").then(setStatus, (e) => setError(errorText(e)));
  useEffect(() => {
    load();
  }, []);

  const add = async () => {
    setAsking(false);
    setBusy(true);
    setError(null);
    try {
      setStatus(await call<LaunchStatus>("add_condebug", { closeGame: true }));
    } catch (e) {
      setError(errorText(e));
      load();
    } finally {
      setBusy(false);
    }
  };
  // Closing Steam (and Deadlock) needs a yes first; with both closed there is nothing to ask.
  const start = async () => {
    const fresh = await call<LaunchStatus>("get_launch_options").catch(() => status);
    if (fresh) setStatus(fresh);
    if (fresh?.steamRunning || fresh?.gameRunning) setAsking(true);
    else add();
  };

  const set = status?.condebug ?? false;
  const tag = set ? (
    <span className="tag ok">set in Steam</span>
  ) : view?.consoleLogExists ? (
    <span className="tag">console.log found</span>
  ) : status ? (
    <span className="tag missing">not set</span>
  ) : null;

  return (
    <Panel title="Launch option -condebug" aside={tag}>
      <div className="stack">
        <p className="card-intro" style={{ margin: 0 }}>
          Without this option Deadlock writes no console.log and the Live page stays empty. Set in Steam, it works however you start
          the game. The Deadlock Mod Manager adds it only when you start the game with its Play button.
        </p>
        {status?.options != null && (
          <p className="muted small" style={{ margin: 0 }}>
            Launch options in Steam: {status.options.trim() ? <code>{status.options}</code> : "none"}
          </p>
        )}
        {error && <ErrorNote error={error} />}
        {!set && asking && status && (
          <Note tone="warn">
            <p style={{ margin: "0 0 8px" }}>
              Steam only keeps the change when it is closed, so Statlock closes{" "}
              {status.gameRunning ? (
                <>
                  <strong>Deadlock</strong> (a running match is left) and{" "}
                </>
              ) : null}
              <strong>Steam</strong>, adds <code>-condebug</code> and starts Steam again.
            </p>
            <div className="row">
              <button className="btn primary" type="button" onClick={add}>
                {status.gameRunning ? "Close Deadlock and Steam" : "Close Steam"}
              </button>
              <button className="btn" type="button" onClick={() => setAsking(false)}>
                Cancel
              </button>
            </div>
          </Note>
        )}
        {!set && !asking && (
          <div className="row">
            <button className="btn primary" type="button" disabled={busy || !status || status.options == null} onClick={start}>
              {busy ? "Waiting for Steam to close…" : "Add -condebug in Steam"}
            </button>
            <button className="btn ghost" type="button" disabled={busy} onClick={load}>
              Check again
            </button>
          </div>
        )}
        {status && status.options == null && !set && (
          <p className="muted small" style={{ margin: 0 }}>
            Statlock found no Steam settings with Deadlock in them. Start Deadlock once from Steam, or set the option by hand.
          </p>
        )}
        <p className="muted small" style={{ margin: 0 }}>
          Statlock changes only Deadlock&apos;s launch options in Steam&apos;s <code>localconfig.vdf</code> and keeps a copy of the file
          first. By hand: Steam › Library › right-click Deadlock › Properties › Launch Options, add <code>-condebug</code>, then restart
          Deadlock.
        </p>
      </div>
    </Panel>
  );
}

export function StartupPanel(props: PanelProps) {
  const { view } = props;
  const { busy, run } = useRun(props);
  return (
    <Panel title="Start with your computer">
      <label className="check">
        <input
          type="checkbox"
          checked={view?.autostart ?? false}
          disabled={!view || busy}
          onChange={(e) => run("set_autostart", { enabled: e.target.checked })}
        />
        <span>
          Start Statlock minimized when you sign in
          <span className="muted small" style={{ display: "block" }}>
            So it is already watching when you start Deadlock, and the build loader always gets its build.
          </span>
        </span>
      </label>
    </Panel>
  );
}

export function OverlayPanel(props: PanelProps) {
  const { view } = props;
  const { busy, run } = useRun(props);
  return (
    <Panel title="Overlay in the match">
      <label className="check">
        <input
          type="checkbox"
          checked={view?.autoOverlay ?? true}
          disabled={!view || busy}
          onChange={(e) => run("set_auto_overlay", { enabled: e.target.checked })}
        />
        <span>
          Open the overlay when a match starts
          <span className="muted small" style={{ display: "block" }}>
            In a match it is only visible while Deadlock is in front, so it goes away when you tab out. It closes after the match
            unless you opened it yourself on Live. It never takes focus from the game and needs borderless window mode.
          </span>
        </span>
      </label>
    </Panel>
  );
}

export function ReportPanel(props: PanelProps) {
  const { view } = props;
  const { busy, run } = useRun(props);
  return (
    <Panel title="Show your own matches sooner">
      <label className="check">
        <input
          type="checkbox"
          checked={view?.reportMatches ?? true}
          disabled={!view || busy}
          onChange={(e) => run("set_report_matches", { enabled: e.target.checked })}
        />
        <span>
          Report the match ID to deadlock-api.com after each match
          <span className="muted small" style={{ display: "block" }}>
            Otherwise deadlock-api.com picks up matches with a delay of up to a day. Asking for an unknown match queues it there.
            Only the match ID from console.log is sent.
          </span>
        </span>
      </label>
    </Panel>
  );
}

/** The settings as the Rust side reports them, loaded once. */
export function useSettingsView() {
  const [view, setView] = useState<SettingsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    call<SettingsView>("get_settings").then(setView, (e) => setError(errorText(e)));
  }, []);
  return { view, setView, error, setError };
}

export function SettingsPage() {
  const { view, setView, error, setError } = useSettingsView();
  const props = { view, onView: setView, onError: setError };

  return (
    <>
      <PageHeader
        title="Settings"
        subtitle="Statlock reads Deadlock's log and calls the Deadlock API. The optional build loader is the only file it puts in the game folder."
      />

      <div className="stack settings">
        {error && <ErrorNote error={error} />}
        <h2 className="section-label">Deadlock</h2>
        <GameFolderPanel {...props} />
        <CondebugPanel view={view} />
        <BuildLoaderPanel {...props} />
        <h2 className="section-label">Statlock</h2>
        <StartupPanel {...props} />
        <OverlayPanel {...props} />
        <ReportPanel {...props} />

        <Panel title="API key" aside={view?.apiKeySet ? <span className="tag ok">set</span> : <span className="tag">not set</span>}>
          <p className="card-intro" style={{ margin: 0 }}>
            Optional. Without a key the Deadlock API allows 6 live lookups per hour and IP. A key is only read from the environment
            variable <code>DEADLOCK_API_KEY</code> and never stored. Restart Statlock afterwards.
          </p>
        </Panel>

        <div className="row">
          <button className="btn ghost" type="button" onClick={() => window.dispatchEvent(new Event("statlock:setup"))}>
            Run the setup again
          </button>
        </div>
      </div>
    </>
  );
}
