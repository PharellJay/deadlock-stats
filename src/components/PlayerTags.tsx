import type { Hero } from "../lib/api";
import type { PlayerTag } from "../lib/playerTags";
import { HeroIcon } from "./ui";

const TONE = { good: " ok", bad: " danger", style: "" } as const;
/** Among enemies red marks a threat: their strengths. Their weaknesses stay plain. */
const FOE_TONE = { good: " danger", bad: "", style: "" } as const;

/** What stands out about a player, as short tags; the tooltip has the numbers behind each. */
export function PlayerTags({ tags, heroById, foe }: { tags: PlayerTag[]; heroById: Map<number, Hero>; foe?: boolean }) {
  const tone = foe ? FOE_TONE : TONE;
  return (
    <ul className="player-tags" aria-label="What stands out">
      {tags.map((t) => (
        <li key={t.id} className={`tag${tone[t.tone]}`} title={t.reason}>
          {t.label}
          {t.heroIds?.map((id) => <HeroIcon key={id} hero={heroById.get(id)} size={14} />)}
        </li>
      ))}
    </ul>
  );
}
