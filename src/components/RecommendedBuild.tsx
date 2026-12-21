import { useMemo, useState, type ReactNode } from "react";
import type { Hero } from "../lib/api";
import { shopItemIndex, useHeroById, useItems } from "../lib/assets";
import { buildCode, type GameBuild, type GameBuildCategory } from "../lib/buildCode";
import {
  abilityCurrencyChanges,
  BUILD_SECTIONS,
  useAbilityOrder,
  useClosestBuilds,
  useImbueTargets,
  useRecommendedBuild,
  type AbilityOrder,
  type BuildEntry,
  type ImbueTarget,
  type RecommendedBuild,
} from "../lib/builds";
import type { Filters } from "../lib/filters";
import { aboutMinutes, compact, percent, signedPoints } from "../lib/format";
import { AbilityIcon, buyTime, copyText, CopyIdButton, Delta, Empty, ErrorNote, HeroIcon, Icon, ImbueLine, ItemIcon, Sample, Skeleton, WinRate } from "./ui";

type Props = {
  heroId: number;
  enemyIds: number[];
  filters: Filters;
  heroById: Map<number, Hero>;
};

function Entry({ e, heroById, counter, imbue }: { e: BuildEntry; heroById: Map<number, Hero>; counter?: boolean; imbue?: ImbueTarget }) {
  const shown = e.against.slice(0, counter ? 3 : 2);
  return (
    <div className="build-item">
      <ItemIcon item={e.item} size={32} />
      <div className="build-item-text">
        <span className="item-name">{e.item.name}</span>
        <span className="item-stats">
          {counter ? <Delta value={e.delta} /> : <WinRate rate={e.winRate} digits={1} tone={false} />}
          {e.matches > 0 && <Sample n={e.matches} unit="buys" />}
        </span>
        {(shown.length > 0 || (!counter && (e.phase || e.avgBuyS != null))) && (
          <span className="item-stats">
            {!counter && (e.phase ? <span>{e.phase}</span> : e.avgBuyS != null && <span>{buyTime(e.avgBuyS)}</span>)}
            {shown.length > 0 && (
              <span className="inline" style={{ gap: 2 }} title={counter ? "Strong against" : "Also strong against these enemies"}>
                vs
                {shown.map((id) => (
                  <HeroIcon key={id} hero={heroById.get(id)} size={16} />
                ))}
              </span>
            )}
          </span>
        )}
        <ImbueLine target={imbue} />
      </div>
    </div>
  );
}

type SectionId = (typeof BUILD_SECTIONS)[number]["id"];
/** Five columns; the two small optional groups share the last one. */
const BUILD_COLUMNS: SectionId[][] = [["lane"], ["mid"], ["late"], ["counter"], ["ahead", "optional"]];

function SectionHead({ id }: { id: SectionId }) {
  const s = BUILD_SECTIONS.find((x) => x.id === id);
  return (
    <div className="col-head">
      <strong>{s?.label}</strong>
      <span>{s?.hint}</span>
    </div>
  );
}

/** The build for this hero against this enemy team, laid out like an in-game build. */
export function RecommendedBuildView({ heroId, enemyIds, filters, heroById }: Props) {
  const { build, isPending, countersPending, error } = useRecommendedBuild(heroId, enemyIds, filters);
  const { targets } = useImbueTargets(heroId, filters);
  if (error && !build) return <ErrorNote error={error} prefix="Build could not be loaded. " />;
  if (isPending || !build)
    return (
      <div className="build-grid">
        {BUILD_COLUMNS.map((column) => (
          <div key={column.join()} className="build-col">
            {column.map((id) => (
              <SectionHead key={id} id={id} />
            ))}
            <Skeleton rows={5} height={40} />
          </div>
        ))}
      </div>
    );
  const empty = (id: SectionId) => {
    if (id === "counter")
      return enemyIds.length === 0
        ? "Shows up once the enemy team is known."
        : countersPending
          ? "Loading counters …"
          : "Nothing stands out against this team.";
    if (id === "ahead") return "No item stands out for an early lead.";
    return "Not enough matches yet.";
  };
  return (
    <>
    <div className="build-grid">
      {BUILD_COLUMNS.map((column) => (
        <div key={column.join()} className={`build-col ${column.join(" ")}`}>
          {column.map((id) => (
            <section key={id} className={`build-section ${id}`}>
              <SectionHead id={id} />
              {build[id].map((e) => (
                <Entry key={e.item.id} e={e} heroById={heroById} counter={id === "counter"} imbue={targets.get(e.item.id)} />
              ))}
              {build[id].length === 0 && <span className="col-empty">{empty(id)}</span>}
            </section>
          ))}
        </div>
      ))}
    </div>
    <details className="why build-legend">
      <summary>How to read this</summary>
      <p>
        Per item: win rate, purchases behind it, average buy time. Counter: points above the item's usual win rate, and the enemies it
        does best against. If ahead: items that win more than others of their price when bought before 10 minutes.
      </p>
    </details>
    </>
  );
}


const winRate = (rate: number) => `${percent(rate)} WR`;
const minutes = (s: number | null) => (s == null ? null : aboutMinutes(s));
const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" · ");

/** The recommendation as an in-game build, with the numbers as item notes. */
export function toGameBuild(
  build: RecommendedBuild,
  hero: Hero,
  enemyIds: number[],
  heroById: Map<number, Hero>,
  abilityOrder?: AbilityOrder | null,
  imbue: Map<number, ImbueTarget> = new Map(),
): GameBuild {
  const mod = (e: BuildEntry, annotation: string) => ({ abilityId: e.item.id, annotation, imbueAbilityId: imbue.get(e.item.id)?.ability.id });
  const names = (ids: number[]) => ids.map((id) => heroById.get(id)?.name).filter(Boolean).join(", ");
  const core = (name: string, entries: BuildEntry[]): GameBuildCategory => ({
    name,
    width: 340,
    height: 284,
    mods: entries.map((e) => mod(e, join(minutes(e.avgBuyS), winRate(e.winRate), e.against.length ? `strong vs ${names(e.against)}` : null))),
  });
  const categories: GameBuildCategory[] = [
    core("#Citadel_HeroBuilds_Lane", build.lane),
    core("#Citadel_HeroBuilds_MidGame", build.mid),
    core("#Citadel_HeroBuilds_LateGame", build.late),
    {
      name: "Counter",
      width: 520,
      height: 164,
      mods: build.counter.map((e) =>
        mod(e, `${signedPoints(e.delta)} pts${e.against.length ? ` vs ${names(e.against)}` : ""}`),
      ),
    },
    {
      name: "If ahead",
      width: 520,
      height: 164,
      optional: true,
      mods: build.ahead.map((e) => mod(e, join("buy early with spare souls", minutes(e.avgBuyS), winRate(e.winRate)))),
    },
    {
      name: "Optional",
      width: 520,
      height: 164,
      optional: true,
      mods: build.optional.map((e) => mod(e, join(e.phase, winRate(e.winRate)))),
    },
  ].filter((c) => c.mods.length > 0);
  const enemyNames = names(enemyIds);
  const name = `${hero.name} vs ${enemyIds.length ? "this team" : "any team"} (Deadlock Stats)`;
  return {
    heroId: hero.id,
    name: name.length > 40 ? `${hero.name} (Deadlock Stats)` : name,
    description: enemyNames
      ? `Made by Deadlock Stats against ${enemyNames}. Counter: items that win more often than usual against them.`
      : "Made by Deadlock Stats from recent match statistics.",
    categories,
    abilityOrder: abilityOrder ? abilityCurrencyChanges(abilityOrder) : undefined,
  };
}

/**
 * The recommended build as the text of the game's "paste build" button. `code` is null until
 * the build, ability order and imbue targets are loaded; counter items may still be pending.
 */
export function useGameBuildCode(heroId: number, enemyIds: number[], filters: Filters) {
  const heroById = useHeroById();
  const { build, countersPending } = useRecommendedBuild(heroId, enemyIds, filters);
  const abilities = useAbilityOrder(heroId, filters);
  const imbue = useImbueTargets(heroId, filters);
  const hero = heroById.get(heroId);
  const ready = build != null && hero != null && !abilities.isPending && !imbue.isPending;
  const code = useMemo(
    () => (ready ? buildCode(toGameBuild(build, hero, enemyIds, heroById, abilities.order, imbue.targets)) : null),
    [ready, build, hero, enemyIds, heroById, abilities.order, imbue.targets],
  );
  return { code, countersPending };
}

/** Copies the build in the format of the game's own "paste build" button. */
export function CopyBuildButton({
  heroId,
  enemyIds,
  filters,
  primary = true,
  tiny = false,
}: {
  heroId: number;
  enemyIds: number[];
  filters: Filters;
  primary?: boolean;
  tiny?: boolean;
}) {
  const { code, countersPending } = useGameBuildCode(heroId, enemyIds, filters);
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const ready = code != null;
  const copy = async () => {
    if (!code) return;
    const ok = await copyText(code);
    setState(ok ? "copied" : "failed");
    window.setTimeout(() => setState("idle"), 3000);
  };
  return (
    <button
      className={`btn${primary ? " primary" : ""}${tiny ? " tiny" : " lg copy-main"}${state === "copied" && primary ? " done" : ""}`}
      type="button"
      disabled={!ready}
      onClick={copy}
      title={countersPending ? "Counter items are still loading" : "Copies the build for the Paste button in Deadlock's build editor"}
    >
      <Icon name={state === "copied" ? "check" : state === "failed" ? "alert" : "copy"} size={tiny ? 13 : 16} />
      {state === "copied"
        ? tiny
          ? "Copied"
          : "Copied, paste it in the build editor"
        : state === "failed"
          ? "Copy failed, try again"
          : tiny
            ? "Copy build"
            : "Copy build for Deadlock"}
    </button>
  );
}

/**
 * How the copied build gets into the game. With the build loader installed it loads itself,
 * so the paste steps fold away.
 */
export function UseInGame({ modInstalled }: { modInstalled: boolean }) {
  const steps = (
    <ol className="paste-steps">
      <li>
        Copy the build with the button at the top, then open the shop (B) › <strong>Browse builds</strong> ›{" "}
        <strong>Create new build</strong>.
      </li>
      <li>
        Click <strong>Paste</strong> in the build editor and save.
      </li>
    </ol>
  );
  return (
    <div className="stack tight">
      {modInstalled ? (
        <>
          <p className="status live" style={{ margin: 0 }}>
            <span className="status-dot" />
            The build loader is installed: in a match it loads this build on its own.
          </p>
          <details className="why">
            <summary>Load it by hand</summary>
            <p>
              Click <strong>Load Deadlock Stats build</strong> in the shop, or paste it:
            </p>
            {steps}
          </details>
        </>
      ) : (
        <>
          {steps}
          <p className="card-intro" style={{ margin: 0 }}>
            Quicker: the build loader under Settings adds a <strong>Load Deadlock Stats build</strong> button to the shop.
          </p>
        </>
      )}
      <details className="why">
        <summary>What arrives in game</summary>
        <p>The sections Lane, Mid game, Late game, Counter and Optional, each item with its numbers as a note, plus the skill order.</p>
      </details>
    </div>
  );
}

/** Published in-game builds closest to the recommendation, ready to pick by ID. */
export function ClosestBuilds({ heroId, enemyIds, filters }: Omit<Props, "heroById">) {
  const { build } = useRecommendedBuild(heroId, enemyIds, filters);
  const { closest, isPending, error } = useClosestBuilds(heroId, build);
  const items = useItems();
  const itemById = shopItemIndex(items.data);
  const wanted = useMemo(() => recommendedIds(build), [build]);

  return (
    <div className="stack">
      <p className="card-intro" style={{ margin: 0 }}>
        Search the ID in game under <strong>Browse builds</strong>. Faded items are not in the recommendation.
      </p>
      {isPending || !build ? (
        <Skeleton rows={2} height={92} />
      ) : error ? (
        <ErrorNote error={error} prefix="Published builds could not be searched. " />
      ) : closest.length === 0 ? (
        <Empty>No published build for this hero covers the recommendation yet.</Empty>
      ) : (
        <div className="closest-grid">
        {closest.map((b, i) => (
          <div key={b.id} className={`closest-build${i === 0 ? " best" : ""}`}>
            <div className="row between nowrap">
              <div className="stack tight" style={{ gap: 2, minWidth: 0 }}>
                <span className="row nowrap" style={{ gap: 8, minWidth: 0 }}>
                  <strong className="ellipsis">{b.name}</strong>
                  <span className="tag accent">{Math.round(b.match * 100)}% match</span>
                </span>
                <span className="small muted">
                  ID <span className="num">{b.id}</span>
                  {b.winRate != null && (
                    <>
                      {" "}
                      · <WinRate rate={b.winRate} digits={1} /> in <span className="num">{compact(b.matches)}</span> matches
                    </>
                  )}
                  {b.weeklyFavorites ? ` · ${compact(b.weeklyFavorites)} favorites this week` : ""}
                </span>
              </div>
              <CopyIdButton id={b.id} label="Copy ID" />
            </div>
            <div className="closest-categories">
              {b.categories.slice(0, 6).map((c, ci) => (
                <div key={ci} className="closest-category">
                  <span className="small muted ellipsis">{c.name || `Group ${ci + 1}`}</span>
                  <div className="tiles-row">
                    {c.itemIds.map((id) => (
                      <span key={id} className={wanted.has(id) ? "" : "item-tile-dim"}>
                        <ItemIcon item={itemById.get(id)} size={24} />
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            {b.missing.length > 0 && (
              <div className="row small muted" style={{ gap: 4 }}>
                Not in this build:
                {b.missing.slice(0, 8).map((id) => (
                  <ItemIcon key={id} item={itemById.get(id)} size={20} />
                ))}
              </div>
            )}
          </div>
        ))}
        </div>
      )}
    </div>
  );
}

function recommendedIds(build: RecommendedBuild | null) {
  const ids = new Set<number>();
  if (!build) return ids;
  for (const s of BUILD_SECTIONS) for (const e of build[s.id]) ids.add(e.item.id);
  return ids;
}

/** Skill order as a grid: one row per ability, one column per ability point. */
export function AbilityOrderView({ heroId, filters }: { heroId: number; filters: Filters }) {
  const { order, isPending, error } = useAbilityOrder(heroId, filters);
  if (isPending) return <Skeleton rows={4} height={26} />;
  if (error) return <ErrorNote error={error} prefix="Skill order could not be loaded. " />;
  if (!order) return <Empty>Not enough matches for a skill order yet.</Empty>;
  return (
    <AbilityOrderGrid
      order={order}
      summary={
        <>
          The pick most players make at each point · <span className="num">{compact(order.matches)}</span> matches follow it to point{" "}
          {order.dataSteps}
        </>
      }
      footnote="Numbers are ability points in order. Outline: unlock; darker fill: upgrade 1 to 3. Hover a point to see how many players pick it. A less common pick only wins when it clearly wins more at that point. Copying the build includes this order."
    />
  );
}

/** An ability order as a grid: one row per ability, one column per ability point. */
export function AbilityOrderGrid({ order, summary, footnote }: { order: AbilityOrder; summary?: ReactNode; footnote?: ReactNode }) {
  return (
    <div className="stack">
      <div className="skill-head">
        <div className="skill-chain">
          <span className="label">Max order</span>
          {order.maxOrder.map((a, i) => (
            <span key={a.id} className="inline">
              {i > 0 && <span className="muted">›</span>}
              <AbilityIcon ability={a} size={26} />
              <span className="strong small">{a.name}</span>
            </span>
          ))}
        </div>
        {summary && <span className="skill-result small muted">{summary}</span>}
      </div>
      <div className="skill-grid" style={{ gridTemplateColumns: `minmax(96px, 150px) repeat(${order.steps.length}, minmax(18px, 1fr))` }}>
          {order.abilities.map((a) => (
            <div key={a.id} className="skill-row">
              <span className="skill-name">
                <AbilityIcon ability={a} size={24} />
                <span className="small ellipsis">{a.name}</span>
              </span>
              {order.steps.map((s, i) => (
                <span
                  key={i}
                  className={`skill-cell${s.ability.id === a.id ? (s.level === 0 ? " unlock" : ` tier${s.level}`) : ""}`}
                  title={s.ability.id === a.id ? stepTitle(s, order.matches > 0) : undefined}
                >
                  {s.ability.id === a.id ? i + 1 : ""}
                </span>
              ))}
            </div>
          ))}
      </div>
      {footnote && (
        <details className="why">
          <summary>How to read this</summary>
          <p>{footnote}</p>
        </details>
      )}
    </div>
  );
}

function stepTitle(s: AbilityOrder["steps"][number], fromStats: boolean) {
  const parts = [
    s.level === 0 ? "Unlock" : `Upgrade ${s.level}`,
    s.pickShare != null ? `${Math.round(s.pickShare * 100)}% of players pick this here` : fromStats ? "finishes the abilities already started" : null,
    s.avgTimeS != null ? aboutMinutes(s.avgTimeS) : null,
  ];
  return parts.filter(Boolean).join(" · ");
}

/** Item rows for the overlay, same build as the Live page. */
export function CompactBuild({ heroId, enemyIds, filters }: { heroId: number; enemyIds: number[]; filters: Filters }) {
  const { build, isPending } = useRecommendedBuild(heroId, enemyIds, filters);
  const { order } = useAbilityOrder(heroId, filters);
  if (isPending || !build) return <span className="muted small">Loading build …</span>;
  return (
    <div className="compact-build">
      <div className="row between nowrap">
        <span className="label">Build</span>
        <CopyBuildButton heroId={heroId} enemyIds={enemyIds} filters={filters} primary={false} tiny />
      </div>
      {BUILD_SECTIONS.filter((s) => s.id !== "optional").map((s) =>
        build[s.id].length ? (
          <div key={s.id} className="row nowrap" style={{ gap: 4 }}>
            <span className="label">{s.label}</span>
            {build[s.id].map((e) => (
              <ItemIcon key={e.item.id} item={e.item} size={28} />
            ))}
          </div>
        ) : null,
      )}
      {order && (
        <div className="row nowrap" style={{ gap: 4 }}>
          <span className="label">Skills</span>
          {order.maxOrder.map((a, i) => (
            <span key={a.id} className="inline" style={{ gap: 4 }}>
              {i > 0 && <span className="muted small">›</span>}
              <AbilityIcon ability={a} size={26} />
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
