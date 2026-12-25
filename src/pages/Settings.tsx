import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { call, type LaunchStatus, type SettingsView } from "../lib/api";
import { PageTabs } from "../components/SubjectHead";
import { ErrorNote, Note, Panel } from "../components/ui";
import { AddonsWarning } from "../components/AddonsWarning";
import { RecordingSettingsPanels } from "../components/RecordingSettings";
import { HotkeyRow, useRun, type PanelProps } from "../components/settingsParts";
import { errorText } from "../lib/format";
import { modPresent, settingsViewKey, useSettingsQuery } from "../lib/live";
import { WINDOWS } from "../lib/platform";
import { checkForUpdate, installUpdate, useUpdateState } from "../lib/updater";
import { getVersion } from "@tauri-apps/api/app";

const modTag: Record<SettingsView["buildMod"]["state"], { text: string; cls: string }> = {
  noGame: { text: "game not found", cls: "missing" },
  notInstalled: { text: "not installed", cls: "" },
  installed: { text: "installed", cls: "ok" },
  outdated: { text: "updates after the game", cls: "" },
};

export function BuildLoaderPanel(props: PanelProps) {
  const { view } = props;
  const { busy, run } = useRun(props);
  const mod = view?.buildMod;
  const installed = modPresent(view);
  const tag = mod ? modTag[mod.state] : null;
  return (
    <Panel title="Load builds in game" aside={tag && <span className={`tag ${tag.cls}`}>{tag.text}</span>}>
      <div className="stack">
        <p className="card-intro flat">A small mod that puts the build into the shop.</p>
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
        <label className="check">
          <input
            type="checkbox"
            checked={view?.autoLoad ?? true}
            disabled={!view || !installed || busy}
            onChange={(e) => run("set_auto_load", { enabled: e.target.checked })}
          />
          <span>
            Load builds automatically
            <span className="muted small" style={{ display: "block" }}>
              Off: a button in the shop loads them. Changes need a game restart.
            </span>
          </span>
        </label>
        <details className="why">
          <summary>What it does</summary>
          <p>
            It is one file{mod?.file ? <>, <code>{mod.file}</code>,</> : ""} in <code>game/citadel/addons</code>, kept up to date while
            Deadlock is closed. Close Deadlock before you remove it.
          </p>
          <p>
            It reads the enemy heroes from the top bar and keeps one Deadlock Stats build per hero. The game only takes builds from the
            clipboard, so your clipboard is borrowed for about a second.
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
            placeholder={view?.detectedGamePath ?? (WINDOWS ? "…\\steamapps\\common\\Deadlock" : "…/steamapps/common/Deadlock")}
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
            {view.detectedGamePath !== view.effectiveGamePath && (
              <>
                <dt>Detected</dt>
                <dd>{view.detectedGamePath ?? "not found"}</dd>
              </>
            )}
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
        <p className="card-intro flat">Without it Live stays empty.</p>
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
            No Steam settings for Deadlock found. Start it once from Steam.
          </p>
        )}
        <details className="why">
          <summary>By hand</summary>
          <p>
            Steam › Library › right-click Deadlock › Properties › Launch Options, add <code>-condebug</code>, then restart
            Deadlock. The button does the same and keeps a copy of the file it changes.
          </p>
        </details>
      </div>
    </Panel>
  );
}

/** A checkbox that calls `command` with `{ enabled }`. */
function Toggle({
  label,
  hint,
  checked,
  command,
  ...props
}: PanelProps & { label: string; hint: React.ReactNode; checked: boolean | undefined; command: string }) {
  const { busy, run } = useRun(props);
  return (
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
  );
}

/** A settings panel with one checkbox. */
function TogglePanel({ title, ...props }: React.ComponentProps<typeof Toggle> & { title: string }) {
  return (
    <Panel title={title}>
      <Toggle {...props} />
    </Panel>
  );
}

/** The optional deadlock-api.com key. The backend checks and keeps it; it never comes back here. */
function ApiKeyPanel(props: PanelProps) {
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useRun({ ...props, onError: setError });
  const source = props.view?.apiKey ?? null;
  return (
    <Panel
      title="API key"
      aside={source ? <span className="tag ok">{source === "env" ? "from DEADLOCK_API_KEY" : "saved"}</span> : <span className="tag">optional</span>}
    >
      <div className="stack">
        <p className="card-intro" style={{ margin: 0 }}>
          50 instead of 6 live player lookups per hour. Free on request at deadlock-api.com.
        </p>
        <form
          className="row"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run("set_api_key", { key })) setKey("");
          }}
        >
          <input
            className="input wide"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder={source === "saved" ? "Paste a new key to replace the saved one" : "Paste your key"}
            aria-label="API key"
          />
          <button className="btn primary" type="submit" disabled={busy || !key.trim()}>
            {busy ? "Checking…" : "Save"}
          </button>
          {source === "saved" && (
            <button className="btn" type="button" disabled={busy} onClick={() => run("set_api_key", { key: null })}>
              Remove
            </button>
          )}
        </form>
        {error && <ErrorNote error={error} />}
        <p className="muted small" style={{ margin: 0 }}>
          Stored unencrypted on this PC, sent only to deadlock-api.com.
        </p>
      </div>
    </Panel>
  );
}

function AutoUpdateToggle(props: PanelProps) {
  return (
    <Toggle
      {...props}
      label="Update automatically"
      hint={`Installs when the app starts and restarts it. Never while Deadlock runs.${WINDOWS ? "" : " May ask for your password."}`}
      checked={props.view?.autoUpdate}
      command="set_auto_update"
    />
  );
}

/** What happens when the app starts, in one panel for the setup. */
export function StartPanel(props: PanelProps) {
  return (
    <Panel title="Start">
      <div className="stack">
        <AutostartToggle {...props} />
        <AutoUpdateToggle {...props} />
      </div>
    </Panel>
  );
}

/** The installed version, the newest release and whether it installs by itself. */
function UpdatePanel(props: PanelProps) {
  const update = useUpdateState();
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    getVersion().then(setVersion, () => {});
  }, []);
  const busy = update.phase === "checking" || update.phase === "downloading";
  const line =
    update.phase === "checking"
      ? "Checking …"
      : update.phase === "none"
        ? "Up to date."
        : update.phase === "available"
          ? `Version ${update.version} is out.`
          : update.phase === "downloading"
            ? `Downloading version ${update.version}${update.progress != null ? ` (${Math.round(update.progress * 100)}%)` : ""} …`
            : update.phase === "error"
              ? `${update.version ? `Could not install version ${update.version}` : "Could not check for updates"}: ${update.error}`
              : "Checked at the start and every six hours.";
  return (
    <Panel title="Updates" aside={version && <span className="num">v{version}</span>}>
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
      <div style={{ marginTop: 12 }}>
        <AutoUpdateToggle {...props} />
      </div>
    </Panel>
  );
}

function AutostartToggle(props: PanelProps) {
  return (
    <Toggle
      {...props}
      label="Start minimized when you sign in"
      hint="Ready before Deadlock is."
      checked={props.view?.autostart}
      command="set_autostart"
    />
  );
}

export function OverlayPanel(props: PanelProps) {
  const mpo = props.view?.mpo;
  return (
    <Panel title="Overlay">
      <div className="stack">
        <Toggle
          {...props}
          label="Open the overlay when a match starts"
          hint={props.view?.gameFullscreen ? "Hidden now: Deadlock runs in full screen. Set it to borderless window." : "Not in full screen. Use borderless window."}
          checked={props.view?.autoOverlay ?? true}
          command="set_auto_overlay"
        />
        {mpo && (
          <Toggle
            {...props}
            label="Fix stutter while the overlay is open"
            hint={mpo.needsRestart ? <span className="strong">Restart your PC to apply.</span> : "Turns off MPO in Windows, for all programs. Needs a PC restart."}
            checked={mpo.off}
            command="set_mpo_off"
          />
        )}
      </div>
    </Panel>
  );
}

export function OverlayHotkeysPanel(props: PanelProps) {
  const { view } = props;
  const { busy, run } = useRun(props);
  const errorOf = (id: number) => view?.hotkeys.find((h) => h.id === id)?.error;
  const set = (combo: string) => run("set_hotkey", { combo });
  return (
    <Panel title="Hotkey">
      <div className="stack">
        <HotkeyRow
          label="Fold or open the overlay"
          hint="Deadlock does not get this key."
          combo={view?.hotkeyOverlay ?? ""}
          error={errorOf(1)}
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
      title="Match reports"
      label="Report finished matches to deadlock-api.com"
      hint="They show up in minutes instead of up to a day. Only the match ID is sent."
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

const TABS = [
  { id: "general", label: "General" },
  { id: "game", label: "Game" },
  { id: "recording", label: "Recording" },
] as const;
export type SettingsSection = (typeof TABS)[number]["id"];

export function SettingsPage({ section, onSection }: { section: SettingsSection; onSection: (section: SettingsSection) => void }) {
  const { view, setView, error, setError } = useSettingsPanel();
  const props = { view, onView: setView, onError: setError };

  return (
    <>
      <PageTabs
        tabs={TABS}
        value={section}
        onChange={onSection}
        label="Settings"
        aside={
          <button className="btn ghost tiny" type="button" onClick={() => window.dispatchEvent(new Event("deadlock-stats:setup"))}>
            Run setup again
          </button>
        }
      />
      {error && <ErrorNote error={error} />}
      <div className="settings">
        {section === "general" && (
          <>
            <div className="settings-group">
              <Panel title="Autostart">
                <AutostartToggle {...props} />
              </Panel>
              <OverlayPanel {...props} />
              <ReportPanel {...props} />
            </div>
            <div className="settings-group">
              <OverlayHotkeysPanel {...props} />
              <UpdatePanel {...props} />
              <ApiKeyPanel {...props} />
            </div>
          </>
        )}
        {section === "game" && (
          <>
            <div className="settings-group">
              <GameFolderPanel {...props} />
              <CondebugPanel view={view} />
            </div>
            <BuildLoaderPanel {...props} />
          </>
        )}
        {section === "recording" && <RecordingSettingsPanels {...props} />}
      </div>
    </>
  );
}
