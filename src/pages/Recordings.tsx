import { useMemo, useState } from "react";
import { RecordingPlayer, type MatchChoice } from "../components/RecordingPlayer";
import { Empty, ErrorNote, HeroIcon, Icon, Note, PageHeader, Panel, Skeleton } from "../components/ui";
import { call, type Hero } from "../lib/api";
import { heroByCodename, useHeroById, useHeroes } from "../lib/assets";
import { duration, errorText, timeAgo } from "../lib/format";
import { useMatchHistory, useSettingsView } from "../lib/live";
import { changeRecording, useRecorderState, useRecordings } from "../lib/recordingData";
import { fileSize, matchOf, shiftFor, type Recording } from "../lib/recordings";

const KINDS: Record<Recording["kind"], string> = { recording: "Match", clip: "Clip", added: "Added" };
const DAY_MS = 24 * 3600 * 1000;

/** "goes in 3 days", for the age limit. */
function goesIn(deletesAt: number): string {
  const days = Math.ceil((deletesAt - Date.now()) / DAY_MS);
  return days <= 0 ? "goes next" : days === 1 ? "goes in 1 day" : `goes in ${days} days`;
}

export function RecordingsPage({ ownAccountId, onSettings }: { ownAccountId: number | null; onSettings: () => void }) {
  const { list, refresh } = useRecordings();
  const recorder = useRecorderState();
  const settings = useSettingsView();
  const heroes = useHeroes();
  const heroById = useHeroById();
  const history = useMatchHistory(ownAccountId);
  const matchById = useMemo(() => new Map((history.data ?? []).map((m) => [m.match_id, m])), [history.data]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [kind, setKind] = useState<Recording["kind"] | "all">("all");
  /** The video whose deletion waits for a yes. */
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const all = list.data ?? [];
  const video = all.find((v) => v.id === openId) ?? null;
  const heroOf = (v: Recording): Hero | undefined => {
    const played = v.matchId != null ? matchById.get(v.matchId) : undefined;
    return played ? heroById.get(played.hero_id) : heroByCodename(heroes.data, v.heroKey);
  };
  const attempt = async (what: () => Promise<unknown>) => {
    setError(null);
    try {
      await what();
      await refresh();
    } catch (e) {
      setError(errorText(e));
    }
  };
  const add = () =>
    attempt(async () => {
      const added = await call<Recording | null>("add_recording");
      if (!added) return;
      const found = added.matchId == null ? matchOf(added, history.data ?? []) : null;
      if (found) await changeRecording(added.id, { matchId: found.match_id });
      setOpenId(added.id);
    });
  const remove = (v: Recording) =>
    attempt(async () => {
      await call("delete_recording", { id: v.id });
      setDeleting(null);
      setOpenId(null);
    });

  const confirm = (v: Recording) => (
    <Note tone="warn">
      <div className="row between">
        <span>{v.kind === "added" ? "Take it off this list? The file stays." : `Delete this ${v.kind === "clip" ? "clip" : "recording"} (${fileSize(v.sizeBytes)}) for good?`}</span>
        <span className="row">
          <button type="button" className="btn tiny primary" onClick={() => remove(v)}>
            {v.kind === "added" ? "Remove" : "Delete"}
          </button>
          <button type="button" className="btn tiny" onClick={() => setDeleting(null)}>
            Cancel
          </button>
        </span>
      </div>
    </Note>
  );
  const keep = (v: Recording) => (
    <button type="button" className="btn ghost tiny" aria-pressed={v.keep} title="Automatic deletion leaves it alone" onClick={() => attempt(() => changeRecording(v.id, { keep: !v.keep }))}>
      <Icon name={v.keep ? "check" : "pin"} size={13} />
      {v.keep ? "Kept" : "Keep"}
    </button>
  );

  /** The matches closest in time, newest first, with the one already picked. */
  const choices = (v: Recording): MatchChoice[] =>
    v.kind !== "added" && v.matchId != null
      ? []
      : (history.data ?? [])
          .map((m) => ({ m, away: v.matchId === m.match_id ? -1 : Math.abs(m.start_time - v.startedAt / 1000) }))
          .sort((a, b) => a.away - b.away)
          .slice(0, 20)
          .sort((a, b) => b.m.start_time - a.m.start_time)
          .map(({ m }) => ({
            matchId: m.match_id,
            shiftS: shiftFor(v, m),
            label: `${heroById.get(m.hero_id)?.name ?? "?"}, ${m.match_result === m.player_team ? "win" : "loss"} ${m.player_kills}/${m.player_deaths}/${m.player_assists}, ${timeAgo(m.start_time)}`,
          }));

  if (video) {
    const hero = heroOf(video);
    const played = video.matchId != null ? matchById.get(video.matchId) : undefined;
    return (
      <>
        <PageHeader
          title={hero?.name ?? KINDS[video.kind]}
          subtitle={
            <>
              {video.kind !== "recording" && `${KINDS[video.kind]} · `}
              {played && `${played.match_result === played.player_team ? "Win" : "Loss"} · ${played.player_kills}/${played.player_deaths}/${played.player_assists} · `}
              {timeAgo(video.startedAt / 1000)}
            </>
          }
          actions={
            <>
              {video.kind === "recording" && keep(video)}
              <button type="button" className="btn ghost tiny" onClick={() => attempt(() => call("show_recording", { id: video.id }))}>
                Show in folder
              </button>
              <button type="button" className="btn ghost tiny" onClick={() => setDeleting(video.id)}>
                {video.kind === "added" ? "Remove" : "Delete"}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setOpenId(null);
                  setDeleting(null);
                }}
              >
                All videos
              </button>
            </>
          }
        />
        {error && <ErrorNote error={error} />}
        {deleting === video.id && confirm(video)}
        <RecordingPlayer key={video.id} video={video} accountId={ownAccountId} heroById={heroById} matches={choices(video)} onChanged={() => void refresh()} onOpen={setOpenId} />
      </>
    );
  }

  const kinds = (["recording", "clip", "added"] as const).filter((k) => all.some((v) => v.kind === k));
  const picked = kinds.some((k) => k === kind) ? kind : "all";
  const rows = all.filter((v) => picked === "all" || v.kind === picked);
  const bytes = rows.reduce((sum, v) => sum + (v.kind === "added" ? 0 : v.sizeBytes), 0);
  const on = settings?.recording.enabled ?? false;
  return (
    <>
      <PageHeader
        title="Recordings"
        subtitle={recorder?.phase === "recording" ? "Recording this match" : settings ? (on ? "The next match is recorded" : "Recording is off") : undefined}
        actions={
          <>
            <button type="button" className="btn" onClick={add}>
              Add a video
            </button>
            <button type="button" className={`btn${settings && !on ? " primary" : ""}`} onClick={onSettings}>
              {settings && !on ? "Set up recording" : "Settings"}
            </button>
          </>
        }
      />
      {error && <ErrorNote error={error} />}
      {recorder?.problem && <Note tone="warn">{recorder.problem}</Note>}
      <Panel
        title="Videos"
        flush
        aside={
          <>
            {bytes > 0 && <span className="num">{fileSize(bytes)}</span>}
            {kinds.length > 1 && (
              <div className="tabs" role="group" aria-label="Kind">
                {(["all", ...kinds] as const).map((k) => (
                  <button key={k} type="button" className="tab" aria-pressed={picked === k} onClick={() => setKind(k)}>
                    {k === "all" ? "All" : k === "clip" ? "Clips" : k === "recording" ? "Matches" : "Added"}
                  </button>
                ))}
              </div>
            )}
          </>
        }
      >
        {list.isPending ? (
          <Skeleton />
        ) : list.error ? (
          <ErrorNote error={list.error} />
        ) : rows.length === 0 ? (
          <Empty>{on ? "Your next match shows up here." : "Record your matches, or add a video from OBS, ShadowPlay or another program."}</Empty>
        ) : (
          <table className="table-tight">
            <thead>
              <tr>
                <th>Hero</th>
                <th>Result</th>
                <th className="n">Length</th>
                <th className="n">Size</th>
                <th className="n">When</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rows.map((v) => {
                const hero = heroOf(v);
                const played = v.matchId != null ? matchById.get(v.matchId) : undefined;
                const won = played ? played.match_result === played.player_team : null;
                const ready = v.durationS != null;
                if (deleting === v.id)
                  return (
                    <tr key={v.id}>
                      <td colSpan={6}>{confirm(v)}</td>
                    </tr>
                  );
                return (
                  <tr key={v.id} className={ready ? "clickable" : undefined} onClick={() => ready && setOpenId(v.id)}>
                    <td>
                      <span className="inline">
                        <button type="button" className="link inline strong" disabled={!ready}>
                          <HeroIcon hero={hero} />
                          {hero?.name ?? "Unknown hero"}
                        </button>
                        {v.kind !== "recording" && <span className="tag">{KINDS[v.kind]}</span>}
                        {v.missing && ready && <span className="tag missing">file missing</span>}
                      </span>
                    </td>
                    <td>{won == null ? <span className="muted">–</span> : <span className={`result ${won ? "win" : "loss"}`}>{won ? "Win" : "Loss"}</span>}</td>
                    <td className="n">{v.durationS != null ? duration(v.durationS) : "recording"}</td>
                    <td className="n">{v.missing ? "–" : fileSize(v.sizeBytes)}</td>
                    <td className="n muted" title={v.deletesAt != null ? "Automatic deletion" : undefined}>
                      {v.deletesAt != null ? goesIn(v.deletesAt) : timeAgo(v.startedAt / 1000)}
                    </td>
                    <td>
                      {ready && (
                        <span className="recordings-actions" onClick={(e) => e.stopPropagation()}>
                          {v.kind === "recording" && keep(v)}
                          <button type="button" className="icon-btn" aria-label={v.kind === "added" ? "Remove from the list" : "Delete"} onClick={() => setDeleting(v.id)}>
                            <Icon name="close" size={14} />
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
