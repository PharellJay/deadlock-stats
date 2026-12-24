import { useQuery } from "@tanstack/react-query";
import { convertFileSrc } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiCallError, apiGet, call, matchMetadataSchema, query, type Hero } from "../lib/api";
import { duration, errorText } from "../lib/format";
import { changeRecording } from "../lib/recordingData";
import { fileSize, moments, type Moment, type MomentKind, type Recording } from "../lib/recordings";
import { objectiveEvents, REGULAR_MODE } from "../lib/replay";
import { ErrorNote, HeroIcon, Icon, Note } from "./ui";

const SPEEDS = [0.5, 1, 2];
/** A click on a moment starts this long before it. */
const LEAD_IN_S = 8;
/** What a new clip takes in around the current moment. */
const CLIP_BEFORE_S = 15;
const CLIP_AFTER_S = 5;
const KINDS: { kind: MomentKind; label: string }[] = [
  { kind: "mark", label: "Marks" },
  { kind: "kill", label: "Kills" },
  { kind: "death", label: "Deaths" },
  { kind: "assist", label: "Assists" },
  { kind: "objective", label: "Objectives" },
];
/** Kept for the next video of this session: the volume, and the one to go back to after muting. */
let lastVolume = 1;
let lastAudible = 1;

export type MatchChoice = { matchId: number; label: string; shiftS: number };

/** One video with its timeline, the match's moments, and cutting clips. */
export function RecordingPlayer({
  video,
  accountId,
  heroById,
  matches,
  onChanged,
  onOpen,
}: {
  video: Recording;
  accountId: number | null;
  heroById: Map<number, Hero>;
  /** The matches it could be, for a video whose match is not known for sure. */
  matches: MatchChoice[];
  onChanged: () => void;
  onOpen: (id: string) => void;
}) {
  const end = video.durationS ?? 0;
  const el = useRef<HTMLVideoElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [volume, setVolume] = useState(lastVolume);
  const [failed, setFailed] = useState(false);
  const [hidden, setHidden] = useState<ReadonlySet<MomentKind>>(new Set());
  const [clip, setClip] = useState<{ from: number; to: number } | null>(null);
  const [saved, setSaved] = useState<Recording | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const meta = useQuery({
    queryKey: ["match-metadata", video.matchId],
    enabled: video.matchId != null,
    // Without the Steam fallback: opening a video must not use the API's scarce Steam budget.
    queryFn: () => apiGet(`/v1/matches/${video.matchId}/metadata${query({ disable_steam: "true" })}`, matchMetadataSchema),
    staleTime: Infinity,
  });
  const match = meta.data?.match_info ?? null;
  const notThereYet = meta.error instanceof ApiCallError && meta.error.status === 404;
  const all = useMemo(() => {
    // Street Brawl sets its buildings anew every round; the times say nothing there.
    const objectives = match?.game_mode === REGULAR_MODE ? objectiveEvents(match.objectives ?? [], match.mid_boss ?? []) : [];
    return moments(video, match, objectives, accountId);
  }, [video, match, accountId]);
  const shown = useMemo(() => all.filter((m) => !hidden.has(m.kind)), [all, hidden]);

  const seek = useCallback(
    (at: number) => {
      const time = Math.min(end, Math.max(0, at));
      if (el.current) el.current.currentTime = time;
      setNow(time);
    },
    [end],
  );
  const toggle = useCallback(() => {
    const v = el.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  }, []);
  const open = useCallback(
    (m: Moment) => {
      seek(m.at - LEAD_IN_S);
      el.current?.play().catch(() => {});
    },
    [seek],
  );
  const change = async (update: Parameters<typeof changeRecording>[1]) => {
    setError(null);
    try {
      await changeRecording(video.id, update);
      onChanged();
    } catch (e) {
      setError(errorText(e));
    }
  };
  const mark = () => change({ markers: [...video.markers, { at: el.current?.currentTime ?? now, kind: "mark" }] });
  const removeMark = (index: number) => change({ markers: video.markers.filter((_, i) => i !== index) });
  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else box.current?.requestFullscreen().catch(() => {});
  };

  useEffect(() => {
    if (el.current) el.current.playbackRate = speed;
  }, [speed]);
  useEffect(() => {
    lastVolume = volume;
    if (volume > 0) lastAudible = volume;
    if (el.current) el.current.volume = volume;
  }, [volume]);
  // The element fills the app's window; the window has to fill the screen as well.
  useEffect(() => {
    let full = false;
    const follow = () => {
      full = document.fullscreenElement != null;
      void getCurrentWindow().setFullscreen(full).catch(() => {});
    };
    document.addEventListener("fullscreenchange", follow);
    return () => {
      document.removeEventListener("fullscreenchange", follow);
      // Taking the element off the page ends its full screen, but by now nobody listens any more.
      if (document.fullscreenElement) void document.exitFullscreen();
      if (full) void getCurrentWindow().setFullscreen(false).catch(() => {});
    };
  }, []);
  // Set here and not in the markup, so that leaving lets go of the decoder and what is buffered right
  // away, not when the browser gets to it.
  useEffect(() => {
    const v = el.current;
    if (!v) return;
    v.src = convertFileSrc(video.id, "recording");
    return () => {
      v.removeAttribute("src");
      v.load();
    };
  }, [video.id]);

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const on = e.target;
    if (e.ctrlKey || e.altKey || e.metaKey || (on instanceof HTMLInputElement && on.type !== "range") || on instanceof HTMLSelectElement) return;
    const slider = on instanceof HTMLInputElement;
    const at = el.current?.currentTime ?? now;
    // A focused button keeps the space bar for itself.
    if (e.key === " " && !(on instanceof HTMLButtonElement)) toggle();
    else if (e.key === "ArrowLeft" && !slider) seek(at - 5);
    else if (e.key === "ArrowRight" && !slider) seek(at + 5);
    else if (e.key === "m") void mark();
    else if (e.key === "f") fullscreen();
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const down = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, []);

  const saveClip = async () => {
    if (!clip) return;
    setBusy(true);
    setError(null);
    try {
      setSaved(await call<Recording>("cut_clip", { id: video.id, from: clip.from, to: clip.to }));
      setClip(null);
      onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (video.missing || failed) {
    return (
      <Note tone="warn">
        <p style={{ margin: "0 0 8px" }}>{video.missing ? "The file is not there any more." : "This video cannot be played here."}</p>
        {!video.missing && (
          <button type="button" className="btn" style={{ marginBottom: 8 }} onClick={() => call("open_recording", { id: video.id }).catch((e) => setError(errorText(e)))}>
            <Icon name="external" />
            Open in video player
          </button>
        )}
        {error && <ErrorNote error={error} />}
        <p className="small muted folder-path" style={{ margin: 0 }}>
          {video.file}
        </p>
      </Note>
    );
  }
  return (
    <div className="recording">
      <div className="recording-main" ref={box}>
        <video
          ref={el}
          className="recording-video"
          preload="metadata"
          onClick={toggle}
          onDoubleClick={fullscreen}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            e.currentTarget.playbackRate = speed;
            e.currentTarget.volume = volume;
          }}
          onError={() => setFailed(true)}
        />
        <div className="recording-controls">
          <div className="replay-seek">
            <Marks moments={shown} end={end} clip={clip} />
            <input type="range" min={0} max={end} step={0.1} value={now} aria-label="Position in the video" aria-valuetext={duration(now)} onChange={(e) => seek(Number(e.target.value))} />
          </div>
          <div className="recording-bar">
            <button type="button" className="btn replay-play" aria-label={playing ? "Pause" : "Play"} onClick={toggle}>
              <Icon name={playing ? "pause" : "play"} />
            </button>
            <span className="num small replay-clock">
              {duration(now)} <span className="muted">/ {duration(end)}</span>
            </span>
            <button type="button" className="icon-btn" aria-label={volume > 0 ? "Mute" : "Sound on"} onClick={() => setVolume(volume > 0 ? 0 : lastAudible)}>
              <Icon name={volume > 0 ? "sound" : "muted"} />
            </button>
            <input className="recording-volume" type="range" min={0} max={1} step={0.05} value={volume} aria-label="Volume" onChange={(e) => setVolume(Number(e.target.value))} />
            <div className="tabs" role="group" aria-label="Speed">
              {SPEEDS.map((s) => (
                <button key={s} type="button" className="tab num" aria-pressed={speed === s} onClick={() => setSpeed(s)}>
                  {s}×
                </button>
              ))}
            </div>
            <span className="recording-tools">
              <button type="button" className="btn tiny" title="M" onClick={mark}>
                Mark
              </button>
              <button
                type="button"
                className="btn tiny"
                aria-pressed={clip != null}
                onClick={() => {
                  setSaved(null);
                  setClip(clip ? null : { from: Math.max(0, now - CLIP_BEFORE_S), to: Math.min(end, now + CLIP_AFTER_S) });
                }}
              >
                Clip
              </button>
              <button type="button" className="icon-btn" aria-label="Full screen" title="F" onClick={fullscreen}>
                <Icon name="fullscreen" />
              </button>
            </span>
          </div>
          {clip && (
            <div className="recording-clip small">
              <button type="button" className="btn tiny" onClick={() => setClip({ from: now, to: Math.max(clip.to, Math.min(end, now + 1)) })}>
                Start here
              </button>
              <button type="button" className="btn tiny" onClick={() => setClip({ from: Math.min(clip.from, Math.max(0, now - 1)), to: now })}>
                End here
              </button>
              <span className="num" title="A clip starts up to two seconds earlier">
                {duration(clip.from)} – {duration(clip.to)} <span className="muted">({Math.round(clip.to - clip.from)} s)</span>
              </span>
              <span className="recording-tools">
                <button type="button" className="btn tiny ghost" onClick={() => setClip(null)}>
                  Cancel
                </button>
                <button type="button" className="btn tiny primary" disabled={busy || clip.to - clip.from < 1} onClick={saveClip}>
                  {busy ? "Saving …" : "Save clip"}
                </button>
              </span>
            </div>
          )}
          {saved && (
            <div className="recording-clip small" role="status">
              <span>
                Clip saved, {duration(saved.durationS ?? 0)}.
              </span>
              <span className="recording-tools">
                <button type="button" className="btn tiny ghost" onClick={() => call("show_recording", { id: saved.id }).catch((e) => setError(errorText(e)))}>
                  Show in folder
                </button>
                <button type="button" className="btn tiny" onClick={() => onOpen(saved.id)}>
                  Watch
                </button>
              </span>
            </div>
          )}
        </div>
      </div>
      <div className="recording-side">
        {error && <ErrorNote error={error} />}
        <div className="recording-kinds" role="group" aria-label="Shown moments">
          {KINDS.map(({ kind, label }) => {
            const n = all.filter((m) => m.kind === kind).length;
            return (
              <button
                key={kind}
                type="button"
                className="chip"
                aria-pressed={!hidden.has(kind)}
                disabled={n === 0}
                onClick={() => {
                  const next = new Set(hidden);
                  if (!next.delete(kind)) next.add(kind);
                  setHidden(next);
                }}
              >
                <i className={`moment-dot ${kind}`} />
                {label} <span className="num">{n}</span>
              </button>
            );
          })}
        </div>
        <MomentList moments={shown} now={now} heroById={heroById} onOpen={open} onRemove={removeMark} />
        {notThereYet ? (
          <p className="small muted">Objectives follow once the match is on deadlock-api.com.</p>
        ) : meta.error ? (
          <ErrorNote error={meta.error} />
        ) : null}
        {matches.length > 0 && (
          <select
            className="select tiny"
            aria-label="Match in this video"
            value={video.matchId ?? ""}
            onChange={(e) => {
              const picked = matches.find((m) => m.matchId === Number(e.target.value));
              if (picked) void change({ matchId: picked.matchId, shiftS: picked.shiftS });
            }}
          >
            {video.matchId == null && <option value="">Which match is this?</option>}
            {matches.map((m) => (
              <option key={m.matchId} value={m.matchId}>
                {m.label}
              </option>
            ))}
          </select>
        )}
        {match && (
          <div className="recording-shift small">
            <span className="muted">Moments off?</span>
            {[-30, -5, -1, 1, 5, 30].map((by) => (
              <button key={by} type="button" className="btn tiny num" title={`${Math.abs(by)} s ${by < 0 ? "earlier" : "later"} in the video`} onClick={() => change({ shiftS: (video.shiftS ?? 0) + by })}>
                {by > 0 ? `+${by}` : `−${-by}`}
              </button>
            ))}
          </div>
        )}
        <span className="sample">{fileSize(video.sizeBytes)}</span>
      </div>
    </div>
  );
}

/** Above the slider: a line per moment, tall for marks and objectives, and the clip being cut. */
const Marks = memo(function Marks({ moments, end, clip }: { moments: Moment[]; end: number; clip: { from: number; to: number } | null }) {
  const x = (at: number) => (at / Math.max(1, end)) * 1000;
  return (
    <svg className="replay-marks" viewBox="0 0 1000 12" preserveAspectRatio="none" aria-hidden="true">
      {clip && <rect className="clip" x={x(clip.from)} width={Math.max(2, x(clip.to) - x(clip.from))} y={0} height={12} />}
      {moments.map((m, i) => (
        <line key={i} className={m.kind} x1={x(m.at)} x2={x(m.at)} y1={m.kind === "mark" || m.kind === "objective" ? 0 : 6} y2={12} />
      ))}
    </svg>
  );
});

function MomentList({
  moments,
  now,
  heroById,
  onOpen,
  onRemove,
}: {
  moments: Moment[];
  now: number;
  heroById: Map<number, Hero>;
  onOpen: (m: Moment) => void;
  onRemove: (marker: number) => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  const current = moments.filter((m) => m.at <= now + LEAD_IN_S).length - 1;
  // Keeps the current moment in view by scrolling the list only, never the page.
  useEffect(() => {
    const row = list.current?.children[current];
    if (!list.current || !(row instanceof HTMLElement)) return;
    list.current.scrollTop = row.offsetTop - list.current.clientHeight / 2;
  }, [current, moments]);
  if (moments.length === 0) return <p className="small muted recording-moments">Nothing marked. Press M while watching.</p>;
  return (
    <ul ref={list} className="recording-moments">
      {moments.map((m, i) => {
        const hero = m.heroId != null ? heroById.get(m.heroId) : undefined;
        return (
          <li key={`${m.kind}-${m.at}-${i}`}>
            <button type="button" className={`replay-event${i === current ? " now" : ""}`} onClick={() => onOpen(m)}>
              <span className="num muted">{duration(m.at)}</span>
              <i className={`moment-dot ${m.kind}`} />
              {m.kind === "mark" ? (
                <span>Your mark</span>
              ) : m.kind === "assist" ? (
                <span>Assist</span>
              ) : m.kind === "objective" ? (
                <span>
                  {m.label} <span className="muted">{m.ours ? "taken" : "lost"}</span>
                </span>
              ) : (
                <span className="inline moment-kill">
                  {m.kind === "kill" ? "Killed" : m.heroId == null ? "Died" : "Killed by"}
                  {hero && <HeroIcon hero={hero} size={20} />}
                  {hero && <span className="ellipsis">{hero.name}</span>}
                </span>
              )}
            </button>
            {m.marker != null && (
              <button type="button" className="icon-btn" aria-label={`Remove the mark at ${duration(m.at)}`} onClick={() => m.marker != null && onRemove(m.marker)}>
                <Icon name="close" size={13} />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
