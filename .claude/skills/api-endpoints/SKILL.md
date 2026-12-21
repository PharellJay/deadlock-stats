---
name: api-endpoints
description: Check every deadlock-api endpoint Deadlock Stats uses against the live API and its OpenAPI document, and update the app when one has changed, moved, been deprecated or stopped returning data. Use when asked to "check the API endpoints", "is the API still working", when a page shows "Unexpected response from …", or before a release.
---

# Check and Update deadlock-api Endpoints

Deadlock Stats reads everything from the community API at `api.deadlock-api.com`. It is not from Valve and changes without notice. This skill finds every endpoint the app depends on, checks it against `/openapi.json` and a live response, and fixes what drifted.

Adapted from the `stats-dashboard-endpoints` skill of deadlock-mod-manager (GPL-3.0).

## Where the endpoints live

| File | Role |
| --- | --- |
| `src/lib/api.ts` | zod schemas for every response (`.loose()` objects). A failed parse throws "Unexpected response from …". |
| `src/lib/*.ts`, `src/pages/*.tsx` | Requests through `apiGet(path, schema)`. Find them with `rg -o "/v1/[a-z0-9_/{}-]+" src`. |
| `src-tauri/src/api.rs` | Cache TTL per path (`ttl_for`), concurrency, `Retry-After` handling. |
| `src-tauri/src/roster.rs`, `matches.rs`, `lib.rs` | Backend requests: active matches, live broadcast, match reporting, history refetch. |
| `ARCHITECTURE.md` → "Genutzte Endpunkte" | The table of endpoints with their documented limits. Keep it in sync. |

## Step 1: Collect the requests

```powershell
rg -o "/v1/[a-z0-9_/{}-]+" src src-tauri/src | Sort-Object -Unique
```

For each path, note the query parameters the code sends and the zod schema it parses with.

## Step 2: Check against OpenAPI

```powershell
curl.exe -s https://api.deadlock-api.com/openapi.json -o $env:TEMP\deadlock-openapi.json
```

For every path: the path exists, its GET is not `deprecated`, every query parameter the app sends is still declared, and the response fields the schema requires still exist with the same type. Read the operation's description for rate limits.

## Step 3: Request each endpoint once

Use real parameters: a hero id from `/v1/assets/heroes`, an active account and match from `/v1/matches/active`. Parse the answer with the same zod schema, for example in a short Node script, or compare by hand for one-off checks.

Keep the request count small. Analytics endpoints share one ClickHouse budget, `force_refetch` on match history is limited to 1 per hour per IP, and the live broadcast (`/v1/matches/demo/live/query`) costs one of 6 spectates per hour without a key. Do not call the live broadcast or `force_refetch` for this check; check them against OpenAPI only.

`HTTP 429` or network errors are not drift. Wait for `Retry-After` and retry.

## Step 4: Classify and fix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `HTTP 404` | Endpoint moved or removed | Find the replacement in OpenAPI and update the path everywhere it is used, including `ttl_for`. |
| `HTTP 400` | A parameter was renamed or dropped | Rename it. Change values only if the meaning changed. |
| `deprecated` in OpenAPI | Still works, replacement announced | Move to the replacement now. |
| zod parse error | A field was renamed, retyped or dropped | Update the schema and the code that reads the field. Do not make a field optional with a default just to make the error go away. |
| Empty array | A filter is too strict, or the data moved | Inspect the raw response; `min_matches` or the time window may need loosening. |

- Change only what drifted.
- Update the endpoint table in ARCHITECTURE.md (path, purpose, limit, cache).
- Never add an endpoint that is Patreon-only, needs a login, or is limited below what the app's polling needs. `/v1/sql` is off limits.
- Keep every request cached and behind `api.rs`; the hard rules in [AGENTS.md](../../../AGENTS.md) apply.

## Step 5: Verify

```powershell
pnpm typecheck
pnpm test:web
pnpm test:rust
```

Then open the affected pages in `pnpm app:dev` (ask first if the user may have the app open) and confirm they show data. Report which endpoints changed and what the player will notice.

Do not commit. Leave the changes for the user to review.
