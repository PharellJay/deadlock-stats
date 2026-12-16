import { useMemo, useState } from "react";
import { call, type Hero, type Item } from "../lib/api";
import { indexById, shopItems, useHeroes, useItems } from "../lib/assets";
import { buildCode, type GameBuild, type GameBuildCategory } from "../lib/buildCode";
import {
  abilityCurrencyChanges,
  BUILD_SECTIONS,
  useAbilityOrder,
  useClosestBuilds,
  useRecommendedBuild,
  type AbilityOrder,
  type BuildEntry,
  type RecommendedBuild,
} from "../lib/builds";
import type { Filters } from "../lib/filters";
import { compact, errorText } from "../lib/format";
import { buyTime, Delta, HeroIcon, ItemIcon, WinRate } from "./ui";

type Props = {
  heroId: number;
  enemyIds: number[];
  filters: Filters;
  heroById: Map<number, Hero>;
};

function Entry({ e, heroById, counter }: { e: BuildEntry; heroById: Map<number, Hero>; counter?: boolean }) {
  return (
    <div className="build-entry">
      <ItemIcon item={e.item} size={36} />
      <div className="item-card-text">
        <span className="item-name">{e.item.name}</span>
        <span className="small muted row" style={{ gap: 4 }}>
          {counter ? (
            <>
              <Delta value={e.delta} />
              {e.against.length > 0 && <span>vs</span>}
              {e.against.slice(0, 3).map((id) => (
                <HeroIcon key={id} hero={heroById.get(id)} size={16} />
              ))}
            </>
          ) : (
            <>
              <WinRate rate={e.winRate} digits={1} />
              {e.phase ? <span>· {e.phase}</span> : e.avgBuyS != null && <span>· {buyTime(e.avgBuyS)}</span>}
              {e.against.length > 0 && (
                <span className="row" style={{ gap: 2 }} title="Also strong against these enemies">
                  ·{" "}
                  {e.against.slice(0, 2).map((id) => (
                    <HeroIcon key={id} hero={heroById.get(id)} size={16} />
                  ))}
                </span>
              )}
            </>
          )}
        </span>
      </div>
    </div>
  );
}

/** The build for this hero against this enemy team, laid out like an in-game build. */
export function RecommendedBuildView({ heroId, enemyIds, filters, heroById }: Props) {
  const { build, isPending, countersPending, error } = useRecommendedBuild(heroId, enemyIds, filters);
  if (error && !build) return <p className="notice error">{errorText(error)}</p>;
  if (isPending || !build) return <p className="muted">Loading build …</p>;
  return (
    <div className="build-sections">
      {BUILD_SECTIONS.map((s) => {
        const entries = build[s.id];
        const isCounter = s.id === "counter";
        return (
          <div key={s.id} className={`build-section section-${s.id}`}>
            <div className="phase-head">
              <strong>{s.label}</strong> <span className="muted small">{s.hint}</span>
            </div>
            {entries.map((e) => (
              <Entry key={e.item.id} e={e} heroById={heroById} counter={isCounter} />
            ))}
            {entries.length === 0 && (
              <span className="muted small">
                {isCounter
                  ? enemyIds.length === 0
                    ? "Shows up once the enemy team is known."
                    : countersPending
                      ? "Loading …"
                      : "Nothing stands out against this team."
                  : "Not enough data."}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

async function copyText(text: string) {
  try {
    await call("copy_text", { text });
    return true;
  } catch {
    return false;
  }
}

const pct = (rate: number) => `${(rate * 100).toFixed(1)}% WR`;
const minutes = (s: number | null) => (s == null ? null : `~${Math.max(1, Math.round(s / 60))} min`);
const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" · ");

/** The recommendation as an in-game build, with the numbers as item notes. */
export function toGameBuild(
  build: RecommendedBuild,
  hero: Hero,
  enemyIds: number[],
  heroById: Map<number, Hero>,
  abilityOrder?: AbilityOrder | null,
): GameBuild {
  const names = (ids: number[]) => ids.map((id) => heroById.get(id)?.name).filter(Boolean).join(", ");
  const core = (name: string, entries: BuildEntry[]): GameBuildCategory => ({
    name,
    width: 340,
    height: 284,
    mods: entries.map((e) => ({
      abilityId: e.item.id,
      annotation: join(minutes(e.avgBuyS), pct(e.winRate), e.against.length ? `strong vs ${names(e.against)}` : null),
    })),
  });
  const categories: GameBuildCategory[] = [
    core("#Citadel_HeroBuilds_Lane", build.lane),
    core("#Citadel_HeroBuilds_MidGame", build.mid),
    core("#Citadel_HeroBuilds_LateGame", build.late),
    {
      name: "Counter",
      width: 520,
      height: 164,
      mods: build.counter.map((e) => ({
        abilityId: e.item.id,
        annotation: `${e.delta >= 0 ? "+" : ""}${(e.delta * 100).toFixed(1)} pts${e.against.length ? ` vs ${names(e.against)}` : ""}`,
      })),
    },
    {
      name: "Optional",
      width: 520,
      height: 164,
      optional: true,
      mods: build.optional.map((e) => ({ abilityId: e.item.id, annotation: join(e.phase, pct(e.winRate)) })),
    },
  ].filter((c) => c.mods.length > 0);
  const enemyNames = names(enemyIds);
  const name = `${hero.name} vs ${enemyIds.length ? "this team" : "any team"} (Companion)`;
  return {
    heroId: hero.id,
    name: name.length > 40 ? `${hero.name} (Companion)` : name,
    description: enemyNames
      ? `Made by Deadlock Companion against ${enemyNames}. Counter: items that win more often than usual against them.`
      : "Made by Deadlock Companion from recent match statistics.",
    categories,
    abilityOrder: abilityOrder ? abilityCurrencyChanges(abilityOrder) : undefined,
  };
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
  const heroes = useHeroes();
  const heroById = useMemo(() => indexById(heroes.data), [heroes.data]);
  const { build, countersPending } = useRecommendedBuild(heroId, enemyIds, filters);
  const abilities = useAbilityOrder(heroId, filters);
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const hero = heroById.get(heroId);
  const ready = build != null && hero != null && !abilities.isPending;
  const copy = async () => {
    if (!build || !hero) return;
    const ok = await copyText(buildCode(toGameBuild(build, hero, enemyIds, heroById, abilities.order)));
    setState(ok ? "copied" : "failed");
    window.setTimeout(() => setState("idle"), 2500);
  };
  return (
    <button
      className={`btn${primary ? " primary" : ""}${tiny ? " tiny" : ""}`}
      type="button"
      disabled={!ready}
      onClick={copy}
      title={countersPending ? "Counter items are still loading" : "Copies the build for the Paste button in Deadlock's build editor"}
    >
      {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : tiny ? "Copy build" : "Copy build for Deadlock"}
    </button>
  );
}

/** Finds the published in-game build closest to the recommendation, ready to pick by ID. */
export function BuildImport({ heroId, enemyIds, filters }: Omit<Props, "heroById">) {
  const { build } = useRecommendedBuild(heroId, enemyIds, filters);
  const { closest, isPending, error } = useClosestBuilds(heroId, build);
  const items = useItems();
  const itemById = useMemo(() => indexById(shopItems(items.data)), [items.data]);
  const [copied, setCopied] = useState<number | null>(null);
  const wanted = useMemo(() => recommendedIds(build), [build]);

  const copy = async (id: number) => {
    if (await copyText(String(id))) {
      setCopied(id);
      window.setTimeout(() => setCopied((c) => (c === id ? null : c)), 2000);
    }
  };

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="paste-build">
        <CopyBuildButton heroId={heroId} enemyIds={enemyIds} filters={filters} />
        <ol className="muted small" style={{ margin: 0, paddingLeft: 18 }}>
          <li>In Deadlock open the shop (B) → <strong>Browse builds</strong> → <strong>Create new build</strong>.</li>
          <li>Click the <strong>paste</strong> button in the build editor, then save.</li>
        </ol>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        The build arrives with the sections Lane, Mid game, Late game, Counter and Optional, and each item carries its numbers as a
        note. Or take a published build that comes close: search its ID under <strong>Browse builds</strong>.
      </p>
      {isPending || !build ? (
        <p className="muted">Searching published builds …</p>
      ) : error ? (
        <p className="notice error">{errorText(error)}</p>
      ) : closest.length === 0 ? (
        <p className="muted">No published build for this hero covers the recommendation.</p>
      ) : (
        closest.map((b, i) => (
          <div key={b.id} className={`closest-build${i === 0 ? " best" : ""}`}>
            <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
              <div className="stack" style={{ gap: 2, minWidth: 0 }}>
                <span className="row" style={{ gap: 8 }}>
                  <strong className="ellipsis">{b.name}</strong>
                  <span className="tag accent">{Math.round(b.match * 100)}% match</span>
                </span>
                <span className="small muted">
                  ID {b.id}
                  {b.winRate != null && (
                    <>
                      {" "}· <WinRate rate={b.winRate} digits={1} /> in {compact(b.matches)} matches
                    </>
                  )}
                  {b.weeklyFavorites ? ` · ${compact(b.weeklyFavorites)} favorites this week` : ""}
                </span>
              </div>
              <button className={`btn${i === 0 ? " primary" : ""}`} type="button" onClick={() => copy(b.id)}>
                {copied === b.id ? "Copied" : "Copy ID"}
              </button>
            </div>
            <div className="closest-categories">
              {b.categories.slice(0, 6).map((c, ci) => (
                <div key={ci} className="closest-category">
                  <span className="small muted ellipsis">{c.name || `Group ${ci + 1}`}</span>
                  <div className="row" style={{ gap: 3, flexWrap: "wrap" }}>
                    {c.itemIds.map((id) => (
                      <span key={id} className={wanted.has(id) ? "" : "dim"}>
                        <ItemIcon item={itemById.get(id)} size={24} />
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            {b.missing.length > 0 && (
              <div className="row small muted" style={{ gap: 4 }}>
                Missing from the recommendation:
                {b.missing.slice(0, 8).map((id) => (
                  <ItemIcon key={id} item={itemById.get(id)} size={20} />
                ))}
              </div>
            )}
          </div>
        ))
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

function AbilityIcon({ ability, size = 28 }: { ability: Item; size?: number }) {
  return (
    <span className="ability-icon" style={{ width: size, height: size }} title={ability.name ?? ""}>
      {ability.image && <img src={ability.image} alt={ability.name ?? ""} />}
    </span>
  );
}

/** Skill order as a grid: one row per ability, one column per ability point. */
export function AbilityOrderView({ heroId, filters }: { heroId: number; filters: Filters }) {
  const { order, isPending, error } = useAbilityOrder(heroId, filters);
  if (isPending) return <p className="muted">Loading skill order …</p>;
  if (error) return <p className="notice error">{errorText(error)}</p>;
  if (!order) return <p className="muted">Not enough data for a skill order.</p>;
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <span className="muted small">Max order</span>
        {order.maxOrder.map((a, i) => (
          <span key={a.id} className="row" style={{ gap: 6 }}>
            {i > 0 && <span className="muted">›</span>}
            <AbilityIcon ability={a} size={26} />
            <span className="small">{a.name}</span>
          </span>
        ))}
        <span className="muted small" style={{ marginLeft: "auto" }}>
          <WinRate rate={order.winRate} digits={1} /> in {compact(order.matches)} matches ·{" "}
          {(order.share * 100).toFixed(0)}% of players who reached {order.steps.length} points
        </span>
      </div>
      <div className="skill-grid" style={{ gridTemplateColumns: `minmax(120px, 170px) repeat(${order.steps.length}, minmax(22px, 1fr))` }}>
        {order.abilities.map((a) => (
          <div key={a.id} className="skill-row">
            <span className="row skill-name" style={{ gap: 6 }}>
              <AbilityIcon ability={a} size={24} />
              <span className="small ellipsis">{a.name}</span>
            </span>
            {order.steps.map((s, i) => (
              <span
                key={i}
                className={`skill-cell${s.ability.id === a.id ? (s.level === 0 ? " unlock" : ` tier${s.level}`) : ""}`}
                title={s.ability.id === a.id && s.avgTimeS != null ? `~${Math.max(1, Math.round(s.avgTimeS / 60))} min` : undefined}
              >
                {s.ability.id === a.id ? i + 1 : ""}
              </span>
            ))}
          </div>
        ))}
      </div>
      <span className="muted small">
        Numbers are ability points in order. Outline: unlock; filled: upgrade 1–3. The win rate only compares orders of the same
        length, since only long games reach the last points. Included when you copy the build.
      </span>
    </div>
  );
}

/** Item rows for the overlay, same build as the Live page. */
export function CompactBuild({ heroId, enemyIds, filters }: { heroId: number; enemyIds: number[]; filters: Filters }) {
  const { build, isPending } = useRecommendedBuild(heroId, enemyIds, filters);
  const { order } = useAbilityOrder(heroId, filters);
  if (isPending || !build) return <span className="muted small">Loading build …</span>;
  return (
    <div className="compact-build">
      <div className="row" style={{ justifyContent: "flex-end", marginBottom: -2 }}>
        <CopyBuildButton heroId={heroId} enemyIds={enemyIds} filters={filters} primary={false} tiny />
      </div>
      {BUILD_SECTIONS.filter((s) => s.id !== "optional").map((s) =>
        build[s.id].length ? (
          <div key={s.id} className="row" style={{ gap: 4 }}>
            <span className="muted small label">{s.label}</span>
            {build[s.id].map((e) => (
              <ItemIcon key={e.item.id} item={e.item} size={28} />
            ))}
          </div>
        ) : null,
      )}
      {order && (
        <div className="row" style={{ gap: 4 }}>
          <span className="muted small label">Max order</span>
          {order.maxOrder.map((a, i) => (
            <span key={a.id} className="row" style={{ gap: 4 }}>
              {i > 0 && <span className="muted small">›</span>}
              <AbilityIcon ability={a} size={26} />
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
