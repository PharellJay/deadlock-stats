import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Hero } from "../lib/api";
import { useMap } from "../lib/assets";
import { duration } from "../lib/format";
import {
  fightEvents,
  killEvents,
  objectiveEvents,
  objectivePlace,
  onThisMap,
  positionAt,
  REGULAR_MODE,
  tracks,
  type KillEvent,
  type ObjectivePositions,
  type ReplayData,
  type ReplayEvent,
  type ReplayMidBoss,
  type ReplayObjective,
  type ReplayPlayer,
  type Track,
} from "../lib/replay";
import { ErrorNote, HeroIcon, Icon, Skeleton } from "./ui";

/** Game seconds per second. */
const SPEEDS = [1, 5, 15, 30];
/** A click on an event starts this long before it. */
const LEAD_IN_S = 8;
/** Length of the line behind each player. */
const TRAIL_S = 10;
const ICON_SIZE = 24;
/** How often the time and the slider follow while playing; the map itself moves every frame. */
const CLOCK_MS = 200;

const FILTERS = [
  { id: "fights", label: "Fights" },
  { id: "kills", label: "Kills" },
  { id: "objectives", label: "Objectives" },
  { id: "player", label: "Player" },
] as const;
type Filter = (typeof FILTERS)[number]["id"];

type ReplayMatch = {
  duration_s: number;
  game_mode?: number | null;
  replay?: ReplayData | null;
  objectives?: ReplayObjective[] | null;
  mid_boss?: ReplayMidBoss[] | null;
};

/**
 * The match on the minimap: every player's way, kills and objectives, with a list of what happened.
 * Costs nothing until it plays, and then one small canvas.
 */
export function MapReplay({
  match,
  players,
  heroById,
  homeTeam,
  teamTitle,
  focusSlot,
  focusName,
  startAt,
}: {
  match: ReplayMatch;
  players: ReplayPlayer[];
  heroById: Map<number, Hero>;
  homeTeam: number;
  teamTitle: (team: number) => string;
  focusSlot: number | null | undefined;
  focusName: string;
  /** Where the clock stands at first, in seconds; it starts a little before. */
  startAt?: number;
}) {
  const map = useMap();
  const usable = match.replay != null && match.game_mode === REGULAR_MODE;
  const oldMap = usable && map.data != null && !onThisMap(map.data.objective_positions, match.objectives ?? []);
  return (
    <section>
      {!usable || oldMap ? (
        <p className="small muted" style={{ margin: 0 }}>
          {match.replay == null
            ? "deadlock-api.com has no player positions for this match."
            : oldMap
              ? "This match was played on an older map."
              : "Only regular matches have a replay, not other game modes."}
        </p>
      ) : map.error ? (
        <ErrorNote error={map.error} prefix="Map not available. " />
      ) : !map.data || !match.replay ? (
        <Skeleton rows={1} height={360} />
      ) : (
        <Replay
          image={map.data.images.minimap}
          positions={map.data.objective_positions}
          data={match.replay}
          match={match}
          players={players}
          heroById={heroById}
          homeTeam={homeTeam}
          teamTitle={teamTitle}
          focusSlot={focusSlot ?? null}
          focusName={focusName}
          startAt={startAt}
        />
      )}
    </section>
  );
}

function Replay({
  image,
  positions,
  data,
  match,
  players,
  heroById,
  homeTeam,
  teamTitle,
  focusSlot,
  focusName,
  startAt,
}: {
  image: string;
  positions: ObjectivePositions;
  data: ReplayData;
  match: ReplayMatch;
  players: ReplayPlayer[];
  heroById: Map<number, Hero>;
  homeTeam: number;
  teamTitle: (team: number) => string;
  focusSlot: number | null;
  focusName: string;
  startAt?: number;
}) {
  const end = match.duration_s;
  const ways = useMemo(() => tracks(data, players, end), [data, players, end]);
  const kills = useMemo(() => killEvents(players, data.radius), [players, data.radius]);
  const objectives = useMemo(() => objectiveEvents(match.objectives ?? [], match.mid_boss ?? []), [match.objectives, match.mid_boss]);
  const fights = useMemo(() => fightEvents(kills), [kills]);
  const buildings = useMemo(
    () =>
      (match.objectives ?? []).flatMap((o) => {
        const at = objectivePlace(positions, o.team, o.team_objective_id);
        return at ? [{ at, team: o.team, gone: o.destroyed_time_s || Infinity }] : [];
      }),
    [match.objectives, positions],
  );

  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(5);
  const [filter, setFilter] = useState<Filter>(startAt == null ? "fights" : "player");
  /** The time on the clock and the slider; `now` runs ahead of it between two updates. */
  const [shown, setShown] = useState(startAt == null ? 0 : Math.max(0, startAt - LEAD_IN_S));
  const now = useRef(shown);
  const canvas = useRef<HTMLCanvasElement>(null);
  const draw = useRef<() => void>(() => {});

  const seek = useCallback(
    (time: number) => {
      now.current = Math.min(end, Math.max(0, time));
      setShown(now.current);
      draw.current();
    },
    [end],
  );

  // The canvas: sized to its box, redrawn when something it shows changes.
  useEffect(() => {
    const el = canvas.current;
    const g = el?.getContext("2d");
    if (!el || !g) return;
    const css = getComputedStyle(el);
    const colors = {
      teams: [css.getPropertyValue("--amber"), css.getPropertyValue("--sapphire")],
      focus: css.getPropertyValue("--gold"),
      ground: css.getPropertyValue("--bg"),
      text: css.getPropertyValue("--text"),
    };
    const icons = new Map<number, HTMLImageElement>();
    for (const way of ways) {
      const src = heroById.get(way.heroId)?.images.icon_image_small_webp ?? heroById.get(way.heroId)?.images.icon_image_small;
      if (!src || icons.has(way.heroId)) continue;
      const img = new Image();
      img.onload = () => draw.current();
      img.src = src;
      icons.set(way.heroId, img);
    }
    // The player in focus is drawn last, so nobody covers them.
    const ordered = [...ways].sort((a, b) => Number(a.slot === focusSlot) - Number(b.slot === focusSlot));
    draw.current = () => drawMap(g, el, { time: now.current, ways: ordered, kills, buildings, icons, colors, focusSlot });
    const resize = () => {
      const box = el.getBoundingClientRect();
      const side = Math.round(box.width * window.devicePixelRatio);
      if (side > 0 && el.width !== side) el.width = el.height = side;
      draw.current();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    return () => {
      observer.disconnect();
      draw.current = () => {};
    };
  }, [ways, kills, buildings, heroById, focusSlot]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let before = performance.now();
    let clock = before;
    const step = (at: number) => {
      now.current = Math.min(end, now.current + (Math.max(0, at - before) / 1000) * speed);
      before = at;
      draw.current();
      const done = now.current >= end;
      if (done || at - clock >= CLOCK_MS) {
        clock = at;
        setShown(now.current);
      }
      if (done) setPlaying(false);
      else frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      setShown(now.current);
    };
  }, [playing, speed, end]);

  const events = useMemo((): ReplayEvent[] => {
    if (filter === "fights") return fights;
    if (filter === "kills") return kills;
    if (filter === "objectives") return objectives;
    return kills.filter((k) => k.killer === focusSlot || k.victim === focusSlot);
  }, [filter, fights, kills, objectives, focusSlot]);
  const current = events.filter((e) => e.time <= shown).length - 1;
  const openEvent = useCallback(
    (e: ReplayEvent) => {
      seek(e.time - LEAD_IN_S);
      setPlaying(true);
    },
    [seek],
  );

  const score = (team: number) => kills.filter((k) => k.team === team && k.time <= shown).length;
  const away = homeTeam === 0 ? 1 : 0;

  return (
    <div className="replay">
      <div className="replay-map">
        <img src={image} alt="" decoding="async" />
        <canvas ref={canvas} role="img" aria-label={`Positions of all players at ${duration(shown)}`} />
      </div>
      <div className="replay-side">
        <div className="replay-score small">
          <span className={`replay-team t${homeTeam}`}>{teamTitle(homeTeam)}</span>
          <strong className="num">
            {score(homeTeam)} : {score(away)}
          </strong>
          <span className={`replay-team t${away}`}>{teamTitle(away)}</span>
        </div>
        <div className="tabs" role="tablist" aria-label="Events">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" role="tab" className="tab" aria-selected={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.id === "player" ? <span className="replay-player">{focusName}</span> : f.label}
            </button>
          ))}
        </div>
        <EventList events={events} current={current} players={players} heroById={heroById} homeTeam={homeTeam} teamTitle={teamTitle} onOpen={openEvent} />
      </div>
      <div className="replay-bar">
        <button
          type="button"
          className="btn replay-play"
          aria-label={playing ? "Pause" : "Play"}
          onClick={() => {
            if (!playing && now.current >= end) seek(0);
            setPlaying(!playing);
          }}
        >
          <Icon name={playing ? "pause" : "play"} />
        </button>
        <span className="num small replay-clock">
          {duration(shown)} <span className="muted">/ {duration(end)}</span>
        </span>
        <div className="replay-seek">
          <Marks kills={kills} objectives={objectives} end={end} />
          <input
            type="range"
            min={0}
            max={end}
            step={1}
            value={Math.floor(shown)}
            aria-label="Match time"
            aria-valuetext={duration(shown)}
            onChange={(e) => seek(Number(e.target.value))}
          />
        </div>
        <div className="tabs" role="tablist" aria-label="Speed">
          {SPEEDS.map((s) => (
            <button key={s} type="button" role="tab" className="tab num" aria-selected={speed === s} onClick={() => setSpeed(s)}>
              {s}×
            </button>
          ))}
        </div>
      </div>
      <p className="small muted replay-hint">Squares are objectives, hollow once destroyed. A cross is a death, until the respawn. The gold ring is {focusName}.</p>
    </div>
  );
}

/** Above the slider: a short line per kill, a tall one per objective, in the colour of who scored. */
const Marks = memo(function Marks({ kills, objectives, end }: { kills: ReplayEvent[]; objectives: ReplayEvent[]; end: number }) {
  return (
    <svg className="replay-marks" viewBox="0 0 1000 12" preserveAspectRatio="none" aria-hidden="true">
      {[...kills, ...objectives].map((e, i) =>
        e.kind === "fight" ? null : (
          <line key={i} className={`t${e.team}`} x1={(e.time / end) * 1000} x2={(e.time / end) * 1000} y1={e.kind === "objective" ? 0 : 7} y2={12} />
        ),
      )}
    </svg>
  );
});

const EventList = memo(function EventList({
  events,
  current,
  players,
  heroById,
  homeTeam,
  teamTitle,
  onOpen,
}: {
  events: ReplayEvent[];
  current: number;
  players: ReplayPlayer[];
  heroById: Map<number, Hero>;
  homeTeam: number;
  teamTitle: (team: number) => string;
  onOpen: (event: ReplayEvent) => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  // Keep the latest event in view by scrolling the list only, never the page.
  useEffect(() => {
    const row = list.current?.children[current];
    if (!list.current || !(row instanceof HTMLElement)) return;
    list.current.scrollTop = row.offsetTop - list.current.clientHeight / 2;
  }, [current, events]);
  const heroOf = (slot: number | null) => heroById.get(players.find((p) => p.player_slot === slot)?.hero_id ?? -1);
  if (events.length === 0) return <p className="small muted replay-events">None in this match.</p>;
  return (
    <ul ref={list} className="replay-events">
      {events.map((e, i) => (
        <li key={i}>
          <button type="button" className={`replay-event${i === current ? " now" : ""}`} onClick={() => onOpen(e)}>
            <span className="num muted">{duration(e.time)}</span>
            {e.kind === "kill" ? (
              <>
                {e.killer != null ? <HeroIcon hero={heroOf(e.killer)} size={22} /> : <span className="muted">No hero</span>}
                <span className="muted">killed</span>
                <HeroIcon hero={heroOf(e.victim)} size={22} />
                <span className={`replay-team t${e.team}`}>{teamTitle(e.team)}</span>
              </>
            ) : e.kind === "objective" ? (
              <>
                <span>{e.label}</span>
                <span className={`replay-team t${e.team}`}>{teamTitle(e.team)}</span>
              </>
            ) : (
              <>
                <span>{e.slots.length} players</span>
                <strong className="num" title={`Kills, ${teamTitle(homeTeam)} first`}>
                  {e.kills[homeTeam === 0 ? 0 : 1]} : {e.kills[homeTeam === 0 ? 1 : 0]}
                </strong>
                <span className="muted num">{e.until - e.time} s</span>
              </>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
});

// ---------------------------------------------------------------- drawing

type Scene = {
  time: number;
  ways: Track[];
  kills: KillEvent[];
  buildings: { at: { x: number; y: number }; team: number; gone: number }[];
  icons: Map<number, HTMLImageElement>;
  colors: { teams: string[]; focus: string; ground: string; text: string };
  focusSlot: number | null;
};

function drawMap(g: CanvasRenderingContext2D, el: HTMLCanvasElement, s: Scene) {
  const side = el.width;
  const px = side / Math.max(1, el.clientWidth);
  const teamColor = (team: number) => s.colors.teams[team] ?? s.colors.text;
  g.clearRect(0, 0, side, side);
  g.lineCap = g.lineJoin = "round";

  for (const b of s.buildings) {
    const r = 5 * px;
    const standing = s.time < b.gone;
    g.globalAlpha = standing ? 1 : 0.35;
    g.beginPath();
    g.rect(b.at.x * side - r, b.at.y * side - r, 2 * r, 2 * r);
    g.fillStyle = standing ? teamColor(b.team) : s.colors.ground;
    g.fill();
    g.lineWidth = 1.5 * px;
    g.strokeStyle = standing ? s.colors.ground : teamColor(b.team);
    g.stroke();
  }

  const last = Math.floor(s.time);
  for (const way of s.ways) {
    const here = positionAt(way, s.time);
    if (!here) continue;
    const inFocus = way.slot === s.focusSlot;
    g.globalAlpha = 0.55;
    g.lineWidth = (inFocus ? 3 : 2) * px;
    g.strokeStyle = teamColor(way.team);
    g.beginPath();
    g.moveTo(here.x * side, here.y * side);
    let from = here;
    for (let t = last; t >= Math.max(0, last - TRAIL_S); t--) {
      const point = positionAt(way, t);
      // Stop at a respawn or a teleport.
      if (!point || Math.hypot(point.x - from.x, point.y - from.y) > 0.12) break;
      g.lineTo(point.x * side, point.y * side);
      from = point;
    }
    g.stroke();
  }

  g.globalAlpha = 1;
  for (const way of s.ways) {
    const here = positionAt(way, s.time);
    if (!here) continue;
    const inFocus = way.slot === s.focusSlot;
    const r = ((ICON_SIZE + (inFocus ? 4 : 0)) / 2) * px;
    // Players in the base stay whole at the map's edge.
    const edge = r + 4 * px;
    const inside = (v: number) => Math.min(side - edge, Math.max(edge, v * side));
    const [x, y] = [inside(here.x), inside(here.y)];
    const icon = s.icons.get(way.heroId);
    g.beginPath();
    g.arc(x, y, r, 0, 2 * Math.PI);
    g.fillStyle = s.colors.ground;
    g.fill();
    if (icon?.complete && icon.naturalWidth > 0) {
      g.save();
      g.clip();
      g.drawImage(icon, x - r, y - r, 2 * r, 2 * r);
      g.restore();
    }
    g.lineWidth = 2.5 * px;
    g.strokeStyle = teamColor(way.team);
    g.stroke();
    if (inFocus) {
      g.beginPath();
      g.arc(x, y, r + 2.5 * px, 0, 2 * Math.PI);
      g.lineWidth = 2 * px;
      g.strokeStyle = s.colors.focus;
      g.stroke();
    }
  }

  // Where players lie dead, until they respawn.
  for (const k of s.kills) {
    if (!k.at || s.time < k.time || s.time >= k.until) continue;
    const [x, y, r] = [k.at.x * side, k.at.y * side, 5 * px];
    g.beginPath();
    g.moveTo(x - r, y - r);
    g.lineTo(x + r, y + r);
    g.moveTo(x + r, y - r);
    g.lineTo(x - r, y + r);
    // A dark edge keeps the cross readable on top of a hero.
    g.lineWidth = 5 * px;
    g.strokeStyle = s.colors.ground;
    g.stroke();
    g.lineWidth = 2.5 * px;
    g.strokeStyle = teamColor(k.team === 0 ? 1 : 0);
    g.stroke();
  }
}
