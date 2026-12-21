import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { call, type SettingsView } from "../lib/api";
import { errorText } from "../lib/format";
import { settingsViewKey, useSettingsView } from "../lib/live";
import { Note } from "./ui";

/**
 * Shown when a game update took the addons line out of gameinfo.gi: Deadlock then ignores every
 * mod, the build loader included, without any error. One click puts the line back.
 */
export function AddonsWarning() {
  const view = useSettingsView();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (view?.buildMod.addons !== "missing") return null;
  const fix = async () => {
    setBusy(true);
    setError(null);
    try {
      client.setQueryData(settingsViewKey, await call<SettingsView>("enable_addons"));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Note tone="warn">
      <div className="stack tight">
        <span>
          <strong>Deadlock ignores mods right now.</strong> A game update reset <code>gameinfo.gi</code>, the file that tells Deadlock
          to load the addons folder, so the build loader and any other mods stay off.
        </span>
        <div className="row">
          <button className="btn primary" type="button" disabled={busy} onClick={fix}>
            Turn mods back on
          </button>
          <span className="small muted">Takes effect the next time Deadlock starts.</span>
        </div>
        {error && <span className="small bad">{error}</span>}
        <details className="why">
          <summary>What it changes</summary>
          <p>
            Deadlock Stats adds one line, <code>Game citadel/addons</code>, to the search paths in <code>game/citadel/gameinfo.gi</code>: the
            same line mod managers add. Nothing else in the file changes, and a copy of the old file goes to the app's backups folder.
            Verifying the game files in Steam undoes it.
          </p>
        </details>
      </div>
    </Note>
  );
}
