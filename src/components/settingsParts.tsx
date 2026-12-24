import { useState, type KeyboardEvent } from "react";
import { call, type SettingsView } from "../lib/api";
import { errorText } from "../lib/format";
import { WINDOWS } from "../lib/platform";

export type PanelProps = {
  view: SettingsView | null;
  onView: (v: SettingsView) => void;
  onError: (e: string | null) => void;
};

/** Runs a settings command and hands the new view on; errors go to onError. Resolves to whether it worked. */
export function useRun({ onView, onError }: PanelProps) {
  const [busy, setBusy] = useState(false);
  const run = async (command: string, args?: Record<string, unknown>) => {
    setBusy(true);
    onError(null);
    try {
      onView(await call<SettingsView>(command, args));
      return true;
    } catch (e) {
      onError(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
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
export function HotkeyRow({
  label,
  hint,
  combo,
  error,
  busy,
  disabled,
  onSet,
}: {
  label: string;
  hint: string;
  combo: string;
  error: string | null | undefined;
  busy: boolean;
  disabled: boolean;
  onSet: (combo: string) => void;
}) {
  const [listening, setListening] = useState(false);
  const off = disabled || busy || !WINDOWS;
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
      onSet(next);
    }
  };
  return (
    <div className="hotkey-row">
      <div className="stack tight" style={{ gap: 2, flex: 1 }}>
        <span>{label}</span>
        <span className="muted small">{WINDOWS ? hint : "Only on Windows for now."}</span>
        {WINDOWS && error && combo && <span className="small bad">{combo}: {error}</span>}
      </div>
      <button
        type="button"
        className={`btn hotkey${listening ? " listening" : ""}`}
        disabled={off}
        onClick={() => setListening(true)}
        onKeyDown={onKeyDown}
        onBlur={() => setListening(false)}
        aria-label={`${label}: ${combo || "not set"}. Click and press new keys.`}
      >
        {listening ? "Press keys …" : combo || "Not set"}
      </button>
      {combo && (
        <button type="button" className="btn tiny ghost" disabled={off} onClick={() => onSet("")}>
          Turn off
        </button>
      )}
    </div>
  );
}
