import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { ApiCallError, apiGet, call, matchMetadataSchema, query, type Hero, type Item, type RecommendedBuildRecord } from "../lib/api";
import { useGameState, useSteamProfiles } from "../lib/live";
import { shopItemIndex, useItems } from "../lib/assets";
import { BUILD_SECTIONS, PHASES } from "../lib/builds";
import { followedBuild, followedCount } from "../lib/followedBuild";
import { compact, count, duration, timeAgo } from "../lib/format";
import {
  damageBySource,
  deaths,
  flipOutcome,
  laneResults,
  LANE_TIME_S,
  playerSummary,
  purchases,
  soulsLead,
  type DamageMatrix,
  type DetailPlayer,
  type LaneOutcome,
  type LeadPoint,
  type Purchase,
} from "../lib/matchDetail";
import type { MatchReadings, NumberId } from "../lib/strengths";
import { MapReplay } from "./MapReplay";
import { MatchReview } from "./MatchReview";
import { AbilityIcon, ErrorNote, HeroIcon, Icon, ItemIcon, Panel, Skeleton } from "./ui";

/**
 * One match: the souls lead over time, how each lane went, the replay on the map, one player's
 * numbers, purchases and deaths, and the scoreboard. Everything comes from a single metadata request.
 */
type Tab = "review" | "match" | "replay" | "player";

export function MatchDetail({
  matchId,
  heroById,
  highlight,
  replayAt,
  review,
  onClose,
  onSelect,
}: {
  matchId: number;
  heroById: Map<number, Hero>;
  highlight: number;
  /** Opens on the map replay at this second. */
  replayAt?: number;
  /** The match read against the player's rank; left out when there is nothing to compare. */
  review?: { readings: MatchReadings; goal: NumberId | null };
  onClose: () => void;
  onSelect: (id: number) => void;
}) {
  const items = useItems();
  const itemById = shopItemIndex(items.data);
  const itemByClass = useMemo(() => new Map((items.data ?? []).map((i) => [(i.class_name ?? "").toLowerCase(), i])), [items.data]);
  const meta = useQuery({
    queryKey: ["match-metadata", matchId],
    // Without the Steam fallback: opening a match must not use the API's scarce Steam budget.
    queryFn: () => apiGet(`/v1/matches/${matchId}/metadata${query({ disable_steam: "true" })}`, matchMetadataSchema),
    staleTime: Infinity,
  });
  const recommended = useQuery({
    queryKey: ["recommended-build", matchId],
    queryFn: () => call<RecommendedBuildRecord | null>("recommended_build", { matchId }),
  });
  const players = useMemo(() => meta.data?.match_info.players ?? [], [meta.data]);
  const names = useSteamProfiles(players.map((p) => p.account_id));
  const nameOf = new Map((names.data ?? []).map((p) => [p.account_id, p.personaname ?? null]));
  const info = meta.data?.match_info;
  const [focusId, setFocusId] = useState(highlight);
  const [tab, setTab] = useState<Tab>(replayAt != null ? "replay" : review ? "review" : "match");
  const [watchAt, setWatchAt] = useState(replayAt);
  const focus = players.find((p) => p.account_id === focusId) ?? players.find((p) => p.account_id === highlight) ?? players[0];

  const lead = useMemo(() => soulsLead(players), [players]);
  const lanes = useMemo(() => laneResults(players), [players]);
  // Everything is told from the side of the player whose profile this is.
  const profilePlayer = players.find((p) => p.account_id === highlight);
  const ownDeaths = profilePlayer ? deaths(profilePlayer, players) : [];
  const homeTeam = profilePlayer?.team === 1 ? 1 : 0;
  const isMe = useGameState()?.localAccountId === highlight;
  const homeTitle = isMe ? "Your team" : `${nameOf.get(highlight) ?? "This player"}'s team`;
  const teamTitle = useCallback((team: number) => (team === homeTeam ? homeTitle : "Enemy team"), [homeTeam, homeTitle]);
  const homeLead = useMemo(() => (homeTeam === 0 ? lead : lead.map((p) => ({ ...p, lead: -p.lead }))), [lead, homeTeam]);
  const label = (p: DetailPlayer) => nameOf.get(p.account_id) ?? heroById.get(p.hero_id)?.name ?? `Account ${p.account_id}`;

  /** Items held at the end, most expensive first; the scoreboard shows six of them. */
  const finalItems = (list: DetailPlayer["items"]) =>
    (list ?? [])
      .filter((i) => !i.sold_time_s && itemById.has(i.item_id))
      .map((i) => i.item_id)
      .sort((a, b) => (itemById.get(b)?.cost ?? 0) - (itemById.get(a)?.cost ?? 0));

  // The detail takes the place of the page it was opened from: start at its top, and let Escape close it.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const smooth = window.matchMedia("(prefers-reduced-motion: no-preference)").matches;
    root.current?.scrollIntoView({ block: "start", behavior: smooth ? "smooth" : "auto" });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div ref={root} className="match-detail-anchor">
    <Panel
      title={
        <>
          Match <span className="num">{matchId}</span>
          {info && (
            <span className="muted small num" style={{ fontWeight: 400 }}>
              {duration(info.duration_s)} · {timeAgo(info.start_time)}
            </span>
          )}
        </>
      }
      aside={
        <button className="btn ghost tiny" type="button" onClick={onClose}>
          <Icon name="close" size={13} />
          Back
        </button>
      }
    >
      {meta.isPending ? (
        <Skeleton rows={6} height={40} />
      ) : meta.error instanceof ApiCallError && meta.error.status === 404 ? (
        <p className="small muted" style={{ margin: 0 }}>
          No details for this match. Right after the end it can take a few minutes; for some matches they never come.
        </p>
      ) : meta.error ? (
        <ErrorNote error={meta.error} prefix="Details not available. " />
      ) : (
        <div className="match-detail">
          <div className="tabs" role="tablist" aria-label="Match">
            {(
              [
                ...(review ? [["review", isMe ? "Your review" : "Review"] as const] : []),
                ["match", "Match"],
                ["replay", "Map replay"],
                ["player", focus ? (heroById.get(focus.hero_id)?.name ?? "Player") : "Player"],
              ] as const
            ).map(([id, text]) => (
              <button key={id} type="button" role="tab" className="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
                {text}
              </button>
            ))}
          </div>

          {tab === "review" && review && (
            <MatchReview
              readings={review.readings}
              goal={review.goal}
              laneDeathAt={ownDeaths.find((d) => d.time < LANE_TIME_S)?.time ?? null}
              deathAt={ownDeaths[0]?.time ?? null}
              onWatch={(time) => {
                setFocusId(highlight);
                setWatchAt(time);
                setTab("replay");
              }}
            />
          )}

          {tab === "match" && (lead.length > 1 || lanes.length > 0) && (
            <div className="match-overview">
              {lead.length > 1 && (
                <section>
                  <h3 className="label">Souls lead</h3>
                  <SoulsLeadChart points={homeLead} homeTeam={homeTeam} homeName={teamTitle(homeTeam)} />
                </section>
              )}
              {lanes.length > 0 && focus && (
                <section>
                  <h3 className="label" title={`${teamTitle(homeTeam)} is on the left`}>
                    Lanes at {duration(LANE_TIME_S)}
                  </h3>
                  <div className="lane-list">
                    {lanes.map((l) => {
                      const outcome = homeTeam === 0 ? l.outcome : flipOutcome(l.outcome);
                      const own = homeTeam;
                      const other = own === 0 ? 1 : 0;
                      return (
                        <div key={l.lane} className={`lane-row${focus.assigned_lane === l.lane ? " mine" : ""}`}>
                          <span className={`lane-name lane-${l.lane}`}>{l.name}</span>
                          <span className="lane-heroes">
                            {l.heroes[own].map((h) => (
                              <HeroIcon key={h} hero={heroById.get(h)} size={22} />
                            ))}
                          </span>
                          <span className="num small">{compact(l.souls[own])}</span>
                          <span className={`lane-outcome ${outcomeTone(outcome)}`} title={`Souls lead at ${duration(LANE_TIME_S)}`}>
                            {OUTCOME_LABEL[outcome]}
                            <span className="num"> {signedPercent(own === 0 ? l.lead : -l.lead)}</span>
                          </span>
                          <span className="num small muted">{compact(l.souls[other])}</span>
                          <span className="lane-heroes">
                            {l.heroes[other].map((h) => (
                              <HeroIcon key={h} hero={heroById.get(h)} size={22} />
                            ))}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          )}

          {tab === "replay" && info && (
            <MapReplay
              key={matchId}
              match={info}
              players={players}
              heroById={heroById}
              homeTeam={homeTeam}
              teamTitle={teamTitle}
              focusSlot={focus?.player_slot}
              focusName={focus ? label(focus) : "Player"}
              startAt={watchAt}
            />
          )}

          {tab === "player" && (
            <div className="row" style={{ gap: 6 }}>
              {[homeTeam, 1 - homeTeam].flatMap((team) =>
                players
                  .filter((p) => p.team === team)
                  .map((p) => (
                    <button
                      key={p.account_id}
                      type="button"
                      className="hero-pick"
                      aria-pressed={p.account_id === focus?.account_id}
                      title={label(p)}
                      onClick={() => setFocusId(p.account_id)}
                    >
                      <HeroIcon hero={heroById.get(p.hero_id)} size={32} />
                    </button>
                  )),
              )}
            </div>
          )}
          {tab === "player" && focus && info && (
            <PlayerFocus
              player={focus}
              players={players}
              durationS={info.duration_s}
              name={label(focus)}
              heroById={heroById}
              itemById={itemById}
              itemByClass={itemByClass}
              matrix={info.damage_matrix}
              recommended={recommended.data?.accountId === focus.account_id && recommended.data.heroId === focus.hero_id ? recommended.data : null}
            />
          )}

          {tab === "match" && <div className="grid-even">
            {[homeTeam, 1 - homeTeam].map((team) => (
              <div key={team} className={`team team-t${team} scoreboard-team`}>
                <div className="team-head">
                  <h2>{teamTitle(team)}</h2>
                  <span className={`result ${info?.winning_team === team ? "win" : "loss"}`}>{info?.winning_team === team ? "Win" : "Loss"}</span>
                </div>
                {players
                  .filter((p) => p.team === team)
                  .sort((a, b) => b.net_worth - a.net_worth)
                  .map((p) => (
                    <div
                      key={p.account_id}
                      className={`scoreboard-row${p.account_id === highlight ? " me" : ""}`}
                    >
                      <button
                        type="button"
                        className="hero-pick"
                        title={`Show ${label(p)}'s match`}
                        onClick={() => {
                          setFocusId(p.account_id);
                          setTab("player");
                        }}
                      >
                        <HeroIcon hero={heroById.get(p.hero_id)} size={32} />
                      </button>
                      <div style={{ minWidth: 0 }}>
                        <button type="button" className="link name" onClick={() => onSelect(p.account_id)}>
                          {nameOf.get(p.account_id) ?? `Account ${p.account_id}`}
                        </button>
                        <ScoreboardItems ids={finalItems(p.items)} itemById={itemById} />
                      </div>
                      <span className="num small">
                        {p.kills}/{p.deaths}/{p.assists}
                      </span>
                      <span className="num small muted" style={{ textAlign: "right" }}>
                        {(p.net_worth / 1000).toFixed(1)}k
                      </span>
                    </div>
                  ))}
              </div>
            ))}
          </div>}
        </div>
      )}
    </Panel>
    </div>
  );
}

/** Six items at a readable size; the full list is one click away, under the player's portrait. */
function ScoreboardItems({ ids, itemById }: { ids: number[]; itemById: Map<number, Item> }) {
  const shown = ids.slice(0, 6);
  const rest = ids.length - shown.length;
  return (
    <div className="row nowrap" style={{ gap: 3, marginTop: 3 }}>
      {shown.map((id, i) => (
        <ItemIcon key={`${i}-${id}`} item={itemById.get(id)} size={24} />
      ))}
      {rest > 0 && <span className="small muted num">+{rest}</span>}
    </div>
  );
}

const OUTCOME_LABEL: Record<LaneOutcome, string> = { stomp: "Stomp", won: "Won", even: "Even", lost: "Lost", stomped: "Stomped" };
const outcomeTone = (o: LaneOutcome) => (o === "stomp" || o === "won" ? "good" : o === "even" ? "muted" : "bad");
const signedPercent = (x: number) => `${x >= 0 ? "+" : "−"}${Math.round(Math.abs(x) * 100)}%`;

function PlayerFocus({
  player,
  players,
  durationS,
  name,
  heroById,
  itemById,
  itemByClass,
  matrix,
  recommended,
}: {
  player: DetailPlayer;
  players: DetailPlayer[];
  durationS: number;
  name: string;
  heroById: Map<number, Hero>;
  itemById: Map<number, Item>;
  itemByClass: Map<string, Item>;
  matrix: DamageMatrix | null | undefined;
  recommended: RecommendedBuildRecord | null;
}) {
  const sum = playerSummary(player, durationS);
  const bought = purchases(player, (id) => itemById.has(id));
  const died = deaths(player, players);
  const values: [string, string][] = [
    ["Souls / min", count(Math.round(sum.soulsPerMin))],
    ["Hero damage", sum.damage != null ? compact(sum.damage) : "–"],
    ["Damage taken", sum.damageTaken != null ? compact(sum.damageTaken) : "–"],
    ["Healing", sum.healing != null ? compact(sum.healing) : "–"],
    ["Accuracy", sum.accuracy != null ? `${(sum.accuracy * 100).toFixed(1)}%` : "–"],
    ["Last hits / denies", `${player.last_hits ?? "–"} / ${player.denies ?? "–"}`],
  ];
  return (
    <section className="player-focus">
      <div className="player-focus-head">
        <HeroIcon hero={heroById.get(player.hero_id)} size={28} />
        <h3>{name}</h3>
        <span className="small muted">{heroById.get(player.hero_id)?.name}</span>
      </div>
      <div className="hero-focus">
        {values.map(([label, value]) => (
          <div key={label} className="hero-focus-cell">
            <span className="num strong">{value}</span>
            <span className="small muted">{label}</span>
          </div>
        ))}
      </div>
      {bought.length > 0 && (
        <div>
          <h4 className="label">Purchases</h4>
          <div className="purchase-row">
            {bought.map((b, i) => (
              <div key={`${i}-${b.itemId}`} className={`purchase${b.sold != null ? " sold" : ""}`} title={b.sold != null ? `Sold at ${duration(b.sold)}` : undefined}>
                <ItemIcon item={itemById.get(b.itemId)} size={28} />
                <span className="num">{duration(b.time)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {recommended && <FollowedBuild record={recommended} bought={bought} durationS={durationS} itemById={itemById} itemByClass={itemByClass} />}
      <DamageSources matrix={matrix} player={player} players={players} itemByClass={itemByClass} />
      <div>
        <h4 className="label">Deaths</h4>
        {died.length === 0 ? (
          <p className="small muted" style={{ margin: 0 }}>
            No deaths.
          </p>
        ) : (
          <div className="death-row">
            {died.map((d, i) => (
              <span key={i} className="death-chip">
                <span className="num">{duration(d.time)}</span>
                {d.killerHeroId != null ? <HeroIcon hero={heroById.get(d.killerHeroId)} size={18} /> : <span className="muted">?</span>}
                {d.timeToKill != null && <span className="num muted">{d.timeToKill.toFixed(1)} s</span>}
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

/** The build recommended in this match, with the items that were bought. */
function FollowedBuild({
  record,
  bought,
  durationS,
  itemById,
  itemByClass,
}: {
  record: RecommendedBuildRecord;
  bought: Purchase[];
  durationS: number;
  itemById: Map<number, Item>;
  itemByClass: Map<string, Item>;
}) {
  const componentsOf = (id: number) =>
    (itemById.get(id)?.component_items ?? []).map((name) => itemByClass.get(name.toLowerCase())?.id).filter((x): x is number => x != null);
  const startOf = (id: string) => PHASES.find((p) => p.id === id)?.min ?? 0;
  const sections = followedBuild(record.sections, bought, durationS, componentsOf, startOf).filter((s) => s.items.length > 0);
  const core = followedCount(sections, ["lane", "mid", "late"]);
  const counters = followedCount(sections, ["counter"]);
  return (
    <div>
      <h4 className="label">Recommended build</h4>
      <p className="small muted followed-sum">
        <span>
          <strong className="num">
            {core.bought} of {core.total}
          </strong>{" "}
          core items bought
        </span>
        {counters.total > 0 && (
          <span>
            <strong className="num">
              {counters.bought} of {counters.total}
            </strong>{" "}
            counter items bought
          </span>
        )}
        <span>{record.loaded ? "Loaded into the game" : "Not loaded by the build loader"}</span>
      </p>
      <div className="followed-build">
        {sections.map((s) => (
          <div key={s.id}>
            <span className="small muted">
              {BUILD_SECTIONS.find((b) => b.id === s.id)?.label ?? s.id}{" "}
              <span className="num">{s.reached ? `${s.bought}/${s.items.length}` : "not reached"}</span>
            </span>
            <div className="purchase-row">
              {s.items.map((i) => {
                const upgrade = i.within != null ? itemById.get(i.within)?.name : null;
                return (
                  <div key={i.itemId} className={`purchase${i.time == null ? " missed" : ""}`} title={upgrade ? `Bought as part of ${upgrade}` : undefined}>
                    <ItemIcon item={itemById.get(i.itemId)} size={28} />
                    <span className="num">{i.time == null ? "–" : duration(i.time)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <p className="small muted" style={{ margin: "8px 0 0" }}>
        Times are when you bought the item, or something built from it.
      </p>
    </div>
  );
}

/** How many named sources the damage list shows; the rest add up to one line. */
const SOURCE_ROWS = 6;

/** "ability_nano_clustergrenade" → "Nano clustergrenade", for sources the item list does not name. */
function sourceLabel(name: string): string {
  const words = name.replace(/^(citadel_weapon_|citadel_ability_|ability_|upgrade_|modifier_)/, "").replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function sourceKind(item: Item | undefined, name: string): string {
  if (name.includes("melee") || item?.name === "Melee") return "Melee";
  if (item?.type === "weapon" || name.startsWith("citadel_weapon_")) return "Gun";
  if (item?.type === "upgrade" || name.startsWith("upgrade_")) return "Item";
  return "Ability";
}

/** Damage to enemy heroes by weapon, ability and item, as shares of the player's hero damage. */
function DamageSources({
  matrix,
  player,
  players,
  itemByClass,
}: {
  matrix: DamageMatrix | null | undefined;
  player: DetailPlayer;
  players: DetailPlayer[];
  itemByClass: Map<string, Item>;
}) {
  const breakdown = useMemo(() => damageBySource(matrix, player, players), [matrix, player, players]);
  if (!breakdown) return null;
  const shown = breakdown.sources.slice(0, SOURCE_ROWS);
  const rest = breakdown.total - shown.reduce((a, s) => a + s.damage, 0);
  const top = shown[0]?.damage ?? 1;
  return (
    <div>
      <h4 className="label">Damage to heroes by source</h4>
      <div className="damage-list">
        {shown.map((s) => {
          const item = itemByClass.get(s.name.toLowerCase());
          const kind = sourceKind(item, s.name);
          const label = kind === "Gun" ? `${item?.name ? `${item.name} (gun)` : "Gun"}` : kind === "Melee" ? "Melee" : (item?.name ?? sourceLabel(s.name));
          return (
            <div key={s.name} className="damage-row" title={s.crit ? `${compact(s.crit)} of it from crits (${Math.round((s.crit / s.damage) * 100)}%)` : undefined}>
              <span className="damage-icon">
                {item && kind === "Item" ? <ItemIcon item={item} size={22} /> : item?.image ? <AbilityIcon ability={item} size={22} /> : <span className="ability-icon" style={{ width: 22, height: 22 }} />}
              </span>
              <span className="ellipsis small">{label}</span>
              <span className="damage-bar" aria-hidden="true">
                <span style={{ width: `${(s.damage / top) * 100}%` }} />
              </span>
              <span className="num small" style={{ textAlign: "right" }}>
                {Math.round((s.damage / breakdown.total) * 100)}%
              </span>
              <span className="num small muted" style={{ textAlign: "right" }}>
                {compact(s.damage)}
              </span>
            </div>
          );
        })}
        {rest > breakdown.total * 0.005 && (
          <div className="damage-row rest">
            <span className="damage-icon" />
            <span className="small muted">Everything else</span>
            <span />
            <span className="num small muted" style={{ textAlign: "right" }}>
              {Math.round((rest / breakdown.total) * 100)}%
            </span>
            <span className="num small muted" style={{ textAlign: "right" }}>
              {compact(rest)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

const W = 520;
const H = 150;
const PAD = { left: 44, right: 8, top: 10, bottom: 18 };

/** The home team's souls lead over the match: above the line it leads, below the enemy team. */
function SoulsLeadChart({ points, homeTeam, homeName }: { points: LeadPoint[]; homeTeam: number; homeName: string }) {
  const id = useId();
  const svg = useRef<SVGSVGElement>(null);
  const [active, setActive] = useState<number | null>(null);

  const geo = useMemo(() => {
    const end = points[points.length - 1]!.time;
    const peak = Math.max(1000, ...points.map((p) => Math.abs(p.lead)));
    // At most three gridlines on each side of zero.
    const step = [1000, 2000, 5000, 10000, 20000, 50000].find((s) => peak / s <= 3) ?? 100000;
    const top = Math.ceil(peak / step) * step;
    const plotW = W - PAD.left - PAD.right;
    const plotH = H - PAD.top - PAD.bottom;
    const x = (t: number) => PAD.left + (t / end) * plotW;
    const y = (v: number) => PAD.top + ((top - v) / (2 * top)) * plotH;
    const line = points.map((p, i) => `${i ? "L" : "M"}${x(p.time)},${y(p.lead)}`).join("");
    const area = `${line}L${x(end)},${y(0)}L${x(0)},${y(0)}Z`;
    const ticks: number[] = [];
    for (let v = -top; v <= top; v += step) ticks.push(v);
    const minutes: number[] = [];
    for (let m = 10; x(m * 60) < W - PAD.right - 48; m += 10) minutes.push(m);
    return { x, y, line, area, ticks, minutes, end };
  }, [points]);

  const pick = (clientX: number) => {
    const box = svg.current?.getBoundingClientRect();
    if (!box) return;
    const px = ((clientX - box.left) / box.width) * W;
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(geo.x(p.time) - px) < Math.abs(geo.x(points[best]!.time) - px)) best = i;
    });
    setActive(best);
  };

  const last = points[points.length - 1]!;
  const shown = active != null ? points[active]! : null;
  const leader = (lead: number) => (lead === 0 ? "Even" : `${lead > 0 ? homeName : "Enemy team"} +${compact(Math.abs(lead))}`);

  return (
    <div className="chart">
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Souls lead over the match. At the end: ${leader(last.lead)}.`}
        tabIndex={0}
        onPointerMove={(e) => pick(e.clientX)}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          const at = active ?? points.length - 1;
          setActive(Math.min(points.length - 1, Math.max(0, at + (e.key === "ArrowRight" ? 1 : -1))));
        }}
      >
        <defs>
          <clipPath id={`${id}-up`}>
            <rect x={0} y={0} width={W} height={geo.y(0)} />
          </clipPath>
          <clipPath id={`${id}-down`}>
            <rect x={0} y={geo.y(0)} width={W} height={H} />
          </clipPath>
        </defs>
        {geo.ticks.map((v) => (
          <g key={v}>
            <line className={v === 0 ? "chart-zero" : "chart-grid"} x1={PAD.left} x2={W - PAD.right} y1={geo.y(v)} y2={geo.y(v)} />
            <text className="chart-tick" x={PAD.left - 6} y={geo.y(v) + 3.5} textAnchor="end">
              {v === 0 ? "0" : `${v > 0 ? "+" : "−"}${compact(Math.abs(v))}`}
            </text>
          </g>
        ))}
        <path className={`lead-area t${homeTeam}`} d={geo.area} clipPath={`url(#${id}-up)`} />
        <path className={`lead-area t${1 - homeTeam}`} d={geo.area} clipPath={`url(#${id}-down)`} />
        <text className={`chart-tick lead-team t${homeTeam}`} x={PAD.left + 6} y={PAD.top + 10}>
          {homeName} ahead
        </text>
        <text className={`chart-tick lead-team t${1 - homeTeam}`} x={PAD.left + 6} y={H - PAD.bottom - 5}>
          Enemy team ahead
        </text>
        <path className="chart-line" d={geo.line} />
        {shown && <line className="chart-cross" x1={geo.x(shown.time)} x2={geo.x(shown.time)} y1={PAD.top} y2={H - PAD.bottom} />}
        <circle className="chart-dot" cx={geo.x((shown ?? last).time)} cy={geo.y((shown ?? last).lead)} r={4} />
        {geo.minutes.map((m) => (
          <text key={m} className="chart-tick" x={geo.x(m * 60)} y={H - 4} textAnchor="middle">
            {m}:00
          </text>
        ))}
        <text className="chart-tick" x={W - PAD.right} y={H - 4} textAnchor="end">
          {duration(geo.end)}
        </text>
      </svg>
      {shown && (
        <div
          className="chart-tip"
          style={{ left: `${(geo.x(shown.time) / W) * 100}%`, transform: `translateX(${shown.time > geo.end / 2 ? "-100%" : "0"})` }}
        >
          <strong>
            {duration(shown.time)} · {leader(shown.lead)}
          </strong>
          <span className="num">
            {compact(shown.souls[0])} vs {compact(shown.souls[1])} souls
          </span>
        </div>
      )}
    </div>
  );
}
