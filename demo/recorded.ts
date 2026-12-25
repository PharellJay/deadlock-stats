// Where the recorded statistics are and how they are packed. Shared by the demo and record.mjs, so
// it imports nothing.

/** The API path without its time range: the recording holds one, the last two weeks. */
export function keyOf(path: string): string {
  const [name = "", ...query] = path.replace(/^\/v1\//, "").split(/[?&]/);
  const kept = query.filter((part) => !/^(min_unix_timestamp|limit)=/.test(part));
  return kept.length ? `${name}?${kept.join("&")}` : name;
}

/** One file per hero and per rank; everything else is in `general`. */
export function fileOf(key: string): string {
  if (/^analytics\/(player-performance-curve|player-stats)/.test(key)) return `rank-${Math.floor(Number(/min_average_badge=(\d+)/.exec(key)?.[1] ?? 0) / 10)}`;
  if (/bucket=hero&/.test(key)) return "items-by-hero";
  const hero = /[?&]hero_ids?=(\d+)/.exec(key)?.[1];
  return hero ? `hero-${hero}` : "general";
}

type Row = Record<string, unknown>;
export type Table = { columns: string[]; rows: unknown[][] };

/** Lists of equal rows are kept as a table: a third of the size. */
export function pack(rows: Row[], columns: string[]): Table {
  return { columns, rows: rows.map((r) => columns.map((c) => r[c] ?? null)) };
}
export function unpack(data: unknown): unknown {
  if (typeof data !== "object" || data === null || !("columns" in data && "rows" in data)) return data;
  const { columns, rows } = data as Table;
  return rows.map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i]])));
}
