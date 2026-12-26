# Coding conventions

Read [AGENTS.md](../../AGENTS.md) for the hard rules and [testing](TESTING.md) before writing or reviewing tests. Match the surrounding code when you modify a file.

## TypeScript

- Type aliases for object shapes and unions (`type Props = {…}`), as the codebase does. Export the types a caller needs next to the function that returns them.
- Infer response types from their zod schema (`z.infer`), never write them twice.
- Named imports and named exports; imports at the top of the file.
- `noUncheckedIndexedAccess` is on: handle `undefined` from index access and `Map.get` instead of asserting it away. Where a lookup has been checked already, filter with a typed predicate (`(x): x is Item => x != null`).
- Keep pure logic in `src/lib/` modules that import neither React nor Tauri, so `node --test` can load them. Hooks wrap that logic in `builds.ts`, `filters.ts` and `live.ts`.

## React

- Function components with explicit prop types. One page per file in `src/pages/`; components used by more than one page go to `src/components/`.
- Keep a file to one responsibility. When a page grows several substantial child components, follow [split-react-components](../skills/split-react-components/SKILL.md).
- Remote data through TanStack Query: `useQuery` with a query key that contains every input, `apiGet(path, schema)` as the query function. Do not mirror query data into `useState`.
- When adding or reviewing a `useEffect`, read React's [You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect): derive values during render, put user-caused logic in event handlers, keep effects for synchronizing with something outside React (Tauri events, the overlay's window size).

## Styling

- All styles live in `src/styles.css`, built on the custom properties at its top. Use the tokens; do not hard-code a colour, radius or size a token already names. [DESIGN.md](../../DESIGN.md) describes the system.
- Inline `style` only for values computed at runtime (sizes passed as props, grid column counts).
- The overlay has its own rules: no transitions, no animation, fixed 440 px width.

## Rust

- Edition 2024. Errors that reach the frontend are serializable (`ApiError`, or `String` for simple commands) and written in English.
- Never block the async runtime: file watching and HTTP run on tokio tasks; share state through `Arc` with tokio `Mutex`/`RwLock`.
- `log_line` instead of `eprintln!` (it never panics on a closed stderr).
- Parsers for external text (console.log, VDF, API JSON) get unit tests with real samples.

## Comments and validation

Let names, types and small functions carry intent. Add a comment only for what the code cannot say:

- External constraints: Valve's formats, deadlock-api behaviour and limits, WebView2 or Windows quirks, why a value is what it is.
- Exported contracts whose units or edge cases are not obvious from the signature.
- No narrating comments, no commented-out code, no `TODO` without a reason.

Validate data at the boundary (API responses, console.log lines, settings file, command arguments) and trust it afterwards. Catch an error when you can recover, show the user something useful, or add context; catching only to rethrow adds nothing. A failed query renders its error with `errorText`, it is not swallowed.
