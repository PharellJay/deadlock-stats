# Testing

Rules for writing tests and for asking for them in review. Commands are in [AGENTS.md](../../AGENTS.md#commands).

## What to test

- Behavior that can break and that a user would notice: the console.log parser and game-state transitions, roster assembly and retries, cache TTLs and rate-limit handling, match reporting, Steam folder detection, build selection, ability-order selection, and the build-code encoder.
- Leave out tests for what types already guarantee, trivial helpers, copy text and static markup.
- Extend before you add: when a table or fixture already covers the behavior, add a row or a log line there.
- Test at the lowest layer that fails without the fix.

## Where tests live

- Rust unit tests in a `#[cfg(test)] mod tests` at the bottom of the module.
- `src-tauri/tests/console_fixture.rs` replays `tests/fixtures/console_session.log`. A new log pattern gets a line in that fixture, taken from a real log with names and IDs replaced.
- `tests/*.test.mjs` for pure TypeScript modules in `src/lib/`, run by Node's test runner. `test:web` runs every file with that name.
- The build-code encoder has golden codes. When the encoding changes, regenerate them and verify the result decodes with `protoc --decode` against the `CMsgHeroBuild` definition and a zstd decoder; never update a golden only to make the test pass.

## Proof for a bug fix

- **Presentation only** (spacing, colour, alignment): before and after screenshots, no test.
- **Logic, parsing, data or state**: a failing test first, then the fix.

## Live data

Tests never call deadlock-api.com. Use recorded responses. Checks against the live API belong to the [api-endpoints](../skills/api-endpoints/SKILL.md) skill, run by hand, and never touch the live broadcast or `force_refetch`.

## Waiting

Await the event or state change that marks completion; use `tokio::time::pause` for code that schedules retries. A flaky test is fixed, not retried.
