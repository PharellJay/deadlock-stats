import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState, type KeyboardEvent } from "react";
import { call, type LaunchStatus, type SettingsView } from "../lib/api";
import { ErrorNote, Note, PageHeader, Panel } from "../components/ui";
import { AddonsWarning } from "../components/AddonsWarning";
import { errorText } from "../lib/format";
import { modPresent, settingsViewKey, useSettingsQuery } from "../lib/live";
import { checkForUpdate, installUpdate, useUpdateState } from "../lib/updater";
import { getVersion } from "@tauri-apps/api/app";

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
  const installed = modPresent(view);
  const tag = mod ? modTag[mod.state] : null;
  return (
    <Panel title="Load builds in game" aside={tag && <span className={`tag ${tag.cls}`}>{tag.text}</span>}>
      <div className="stack">
        <p className="card-intro" style={{ margin: 0 }}>
          A small mod that adds a <strong>Load Deadlock Stats build</strong> button to the shop in Deadlock.
        </p>
        <AddonsWarning />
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
        <details className="why">
          <summary>What it changes</summary>
          <p>
            Writes one file{mod?.file ? <>, <code>{mod.file}</code>,</> : ""} to <code>game/citadel/addons</code>. Deadlock picks it up
            the next time it starts. When Deadlock Stats brings a new version, it replaces the file by itself while Deadlock is closed. To
            remove it, close Deadlock first.
          </p>
          <p>
            The button loads the build Deadlock Stats picked for your match into your Deadlock Stats build for that hero. Older Deadlock Stats builds of
            the hero are deleted, so each hero keeps one.
          </p>
        </details>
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
              When you open the shop, the build against the enemy team is already there.
            </span>
          </span>
        </label>
        <details className="why">
          <summary>How it works</summary>
          <p>
            The mod reads the enemy heroes from the game's top bar at match start, so the counters are in before your first purchase.
            If the shop opens before the build is ready, it waits a few seconds and says so next to its button. The game only takes
            builds from the clipboard, so Deadlock Stats borrows it for about a second and then puts back what you had copied.
          </p>
        </details>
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
          Without it Deadlock writes no console.log, and the Live page stays empty.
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
              Steam only keeps the change when it is closed, so Deadlock Stats closes{" "}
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
            Deadlock Stats found no Steam settings with Deadlock in them. Start Deadlock once from Steam, or set the option by hand.
          </p>
        )}
        <details className="why">
          <summary>What it changes, and how to do it by hand</summary>
          <p>
            Set in Steam, it works however you start the game; the Deadlock Mod Manager adds it only when you start the game with its
            Play button. Deadlock Stats changes only Deadlock&apos;s launch options in Steam&apos;s <code>localconfig.vdf</code> and keeps a
            copy of the file first.
          </p>
          <p>
            By hand: Steam › Library › right-click Deadlock › Properties › Launch Options, add <code>-condebug</code>, then restart
            Deadlock.
          </p>
        </details>
      </div>
    </Panel>
  );
}

/** A settings panel with one checkbox that calls `command` with `{ enabled }`; `details` folds away. */
function TogglePanel({
  title,
  label,
  hint,
  details,
  checked,
  command,
  ...props
}: PanelProps & { title: string; label: string; hint: string; details?: string; checked: boolean | undefined; command: string }) {
  const { busy, run } = useRun(props);
  return (
    <Panel title={title}>
      <label className="check">
        <input
          type="checkbox"
          checked={checked ?? false}
          disabled={!props.view || busy}
          onChange={(e) => run(command, { enabled: e.target.checked })}
        />
        <span>
          {label}
          <span className="muted small" style={{ display: "block" }}>
            {hint}
          </span>
        </span>
      </label>
      {details && (
        <details className="why" style={{ marginTop: 8 }}>
          <summary>Details</summary>
          <p>{details}</p>
        </details>
      )}
    </Panel>
  );
}

/** The installed version and the newest release; installing is the user's click. */
function UpdatePanel() {
  const update = useUpdateState();
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    getVersion().then(setVersion, () => {});
  }, []);
  const busy = update.phase === "checking" || update.phase === "downloading";
  const line =
    update.phase === "checking"
      ? "Looking for a new version …"
      : update.phase === "none"
        ? "This is the newest version."
        : update.phase === "available"
          ? `Version ${update.version} is out.`
          : update.phase === "downloading"
            ? `Downloading version ${update.version}${update.progress != null ? ` (${Math.round(update.progress * 100)}%)` : ""} …`
            : update.phase === "error"
              ? `${update.version ? `Could not install version ${update.version}` : "Could not check for updates"}: ${update.error}`
              : "Deadlock Stats looks for a new version shortly after it starts and every six hours.";
  return (
    <Panel title="Updates" aside={version && <span className="num">v{version}</span>}>
      <p className="card-intro">Signed releases from the project's GitHub page. Installing restarts Deadlock Stats.</p>
      <p className={`small${update.phase === "error" ? " bad" : ""}`} role="status" style={{ margin: "0 0 10px" }}>
        {line}
      </p>
      <div className="row" style={{ gap: 8 }}>
        {update.phase === "available" ? (
          <button className="btn primary" type="button" onClick={() => void installUpdate()}>
            Install and restart
          </button>
        ) : (
          <button className="btn" type="button" disabled={busy} onClick={() => void checkForUpdate()}>
            Check now
          </button>
        )}
      </div>
    </Panel>
  );
}

export function StartupPanel(props: PanelProps) {
  return (
    <TogglePanel
      {...props}
      title="Start with your computer"
      label="Start Deadlock Stats minimized when you sign in"
      hint="So it is already watching when you start Deadlock, and the build loader always gets its build."
      checked={props.view?.autostart ?? false}
      command="set_autostart"
    />
  );
}

export function OverlayPanel(props: PanelProps) {
  return (
    <TogglePanel
      {...props}
      title="Overlay in the match"
      label="Open the overlay when a match starts"
      hint="Visible only while Deadlock is in front. Needs borderless window mode."
      details="It goes away when you tab out and closes after the match, unless you opened it yourself on Live. It only takes focus from the game while the cursor is free (see the hotkeys)."
      checked={props.view?.autoOverlay ?? true}
      command="set_auto_overlay"
    />
  );
}

/** "Ctrl+Shift+O" from a key press, or null for a key Deadlock Stats cannot register. */
function comboOf(e: KeyboardEvent): string | null {
  const code = e.code;
  const key =
    /^Key([A-Z])$/.exec(code)?.[1] ??
    /^Digit(\d)$/.exec(code)?.[1] ??
    (/^(F\d{1,2}|Numpad\d)$/.test(code) ? code : null) ??
    (["Insert", "Delete", "Home", "End", "PageUp", "PageDown", "Pause", "ScrollLock"].includes(code) ? code : null);
  if (!key) return null;
  const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Win"].filter(Boolean);
  return [...mods, key].join("+");
}

/** One hotkey: click, press the keys; Esc cancels, "Turn off" removes it. */
function HotkeyRow({
  label,
  hint,
  which,
  combo,
  error,
  busy,
  disabled,
  onSet,
}: {
  label: string;
  hint: string;
  which: "overlay" | "cursor";
  combo: string;
  error: string | null | undefined;
  busy: boolean;
  disabled: boolean;
  onSet: (which: "overlay" | "cursor", combo: string) => void;
}) {
  const [listening, setListening] = useState(false);
  const onKeyDown = (e: KeyboardEvent) => {
    if (!listening) return;
    e.preventDefault();
    if (e.key === "Escape") {
      setListening(false);
      return;
    }
    const next = comboOf(e);
    if (next) {
      setListening(false);
      onSet(which, next);
    }
  };
  return (
    <div className="hotkey-row">
      <div className="stack tight" style={{ gap: 2, flex: 1 }}>
        <span>{label}</span>
        <span className="muted small">{hint}</span>
        {error && combo && <span className="small bad">{combo}: {error}</span>}
      </div>
      <button
        type="button"
        className={`btn hotkey${listening ? " listening" : ""}`}
        disabled={disabled || busy}
        onClick={() => setListening(true)}
        onKeyDown={onKeyDown}
        onBlur={() => setListening(false)}
        aria-label={`${label}: ${combo || "not set"}. Click and press new keys.`}
      >
        {listening ? "Press keys …" : combo || "Not set"}
      </button>
      {combo && (
        <button type="button" className="btn tiny ghost" disabled={disabled || busy} onClick={() => onSet(which, "")}>
          Turn off
        </button>
      )}
    </div>
  );
}

export function OverlayHotkeysPanel(props: PanelProps) {
  const { view } = props;
  const { busy, run } = useRun(props);
  const errorOf = (id: number) => view?.hotkeys.find((h) => h.id === id)?.error;
  const set = (which: "overlay" | "cursor", combo: string) => run("set_hotkey", { which, combo });
  return (
    <Panel title="Overlay hotkeys">
      <div className="stack">
        <p className="card-intro" style={{ margin: 0 }}>
          They work while Deadlock is in front. The game does not get these key combinations, so pick ones you do not use in game.
        </p>
        <HotkeyRow
          label="Fold the overlay in and out"
          hint="Folds it down to its title bar. Opens it when it is closed."
          which="overlay"
          combo={view?.hotkeyOverlay ?? ""}
          error={errorOf(1)}
          busy={busy}
          disabled={!view}
          onSet={set}
        />
        <HotkeyRow
          label="Free the mouse cursor"
          hint="Brings the overlay to the front so you can click it; press again to play on. The game runs at its background frame rate meanwhile."
          which="cursor"
          combo={view?.hotkeyCursor ?? ""}
          error={errorOf(2)}
          busy={busy}
          disabled={!view}
          onSet={set}
        />
      </div>
    </Panel>
  );
}

export function ReportPanel(props: PanelProps) {
  return (
    <TogglePanel
      {...props}
      title="Show your own matches sooner"
      label="Report the match ID to deadlock-api.com after each match"
      hint="Your matches show up within minutes instead of up to a day. Only the match ID is sent."
      details="Asking deadlock-api.com for a match it does not know yet queues it there. Only the match ID from console.log is sent, nothing else."
      checked={props.view?.reportMatches ?? true}
      command="set_report_matches"
    />
  );
}

/** The settings view for the panels: the shared query, and an error line for the last command. */
export function useSettingsPanel() {
  const client = useQueryClient();
  const settings = useSettingsQuery();
  const [error, setError] = useState<string | null>(null);
  const setView = useCallback((v: SettingsView) => client.setQueryData(settingsViewKey, v), [client]);
  return { view: settings.data ?? null, setView, error: error ?? (settings.error ? errorText(settings.error) : null), setError };
}

export function SettingsPage() {
  const { view, setView, error, setError } = useSettingsPanel();
  const props = { view, onView: setView, onError: setError };

  return (
    <>
      <PageHeader
        title="Settings"
        subtitle="Deadlock Stats reads Deadlock's log and calls the Deadlock API. In the game folder it only adds the optional build loader, and fixes gameinfo.gi when you ask it to."
      />

      <div className="settings">
        {error && <ErrorNote error={error} />}
        <div className="settings-group">
          <h2 className="section-label">Deadlock</h2>
          <GameFolderPanel {...props} />
          <CondebugPanel view={view} />
          <BuildLoaderPanel {...props} />
        </div>
        <div className="settings-group">
          <h2 className="section-label">Deadlock Stats</h2>
          <StartupPanel {...props} />
          <OverlayPanel {...props} />
          <OverlayHotkeysPanel {...props} />
          <ReportPanel {...props} />
          <UpdatePanel />

          <Panel title="API key" aside={view?.apiKeySet ? <span className="tag ok">set</span> : <span className="tag">not set</span>}>
            <p className="card-intro" style={{ margin: 0 }}>
              Optional: without one, the Deadlock API allows 6 live lookups per hour. Set the environment variable{" "}
              <code>DEADLOCK_API_KEY</code> and restart Deadlock Stats; the key is never stored.
            </p>
          </Panel>

          <div className="row">
            <button className="btn ghost" type="button" onClick={() => window.dispatchEvent(new Event("statlock:setup"))}>
              Run the setup again
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
