# Testing & Sandbox Workflow

## Unit tests (Rstest)

- Tests live in the package-level `tests/` directory, mirroring the `src/` structure (e.g. `packages/builder-rsbuild/tests/preview/`). Cross-package integration tests live in the root `tests/` project.
- Exception: the ported `packages/framework-react/src/plugins/react-docgen-typescript/__tests__/` suite (with its `__fixtures__`/`__snapshots__`) stays in its upstream layout — never relocate it.
- Each project keeps its test config in `define.test()` inside its own `rstack.config.ts`; the root `rstack.config.ts` registers projects with the globs `./packages/*/rstack.config.ts`, `./sandboxes/*/rstack.config.ts` and `./tests/rstack.config.ts`. Rstack CLI loads only `rstack.config.*` for a project entry — a `rstest.config.ts` there would be ignored and the project would run with Rstest defaults. A package or sandbox whose `rstack.config.ts` has no test settings still becomes a project with Rstest defaults (today none of those contain test files). Shared project defaults live in the plain `rstack.shared.ts` module and reach each project through `define.extends([...])`: `sharedConfig` for the common defaults, `sharedConfigWithSetup` for the packages that also load `rstest-setup.ts`. `define.test()` also auto-inherits `define.lib()` through the Rslib adapter unless the project sets `extends`.
- The root `tests/` project sets `include: ['./*.test.ts']` — top level only. A file at `tests/<subdir>/foo.test.ts` never runs and never warns; put cross-package integration tests directly in `tests/` and keep shared code in `tests/helpers/` (not a test glob).
- The shared `rstest-setup.ts` replaces `console.warn`/`console.error` with functions that **throw** unless the message matches its `ignoreList` — a code path that warns fails as a bare `Error: warn: ...` with a stack pointing into `src/`. Spy on the console in the test instead; never silence the warning in `src/`. (The root `tests/` project uses its own spy-free setup.)
- `pnpm test` is not self-contained: the chromatic suites read `sandboxes/react-18/storybook-static/preview-stats.json`, a gitignored build output. On a clean checkout run `pnpm build:sandboxes` first (CI's order) — those `ENOENT` failures are not a regression in your change.

## Sandboxes & e2e (Playwright)

- Update relevant `sandboxes/` when adding or modifying features. Colocate sandbox helpers with their owning packages.
- Sandboxes and e2e resolve the packages through `packages/*/dist`, never `src/`. Unit tests import `src/` and see edits immediately; sandboxes do not. After editing a package's `src/`, run `pnpm --filter ./packages/<dir> build` (or keep root `pnpm dev` running — it runs each package's `dev` watcher, not a Storybook server) before trusting a sandbox or e2e result. Use the `./packages/<dir>` path form: `--filter` otherwise matches the **npm** name, which differs from the directory (`packages/framework-vue3` → `storybook-vue3-rsbuild`), and a bare directory name matches no project yet still exits 0. Watch mode skips dts generation and preserves declarations from the last full build; set `SB_WATCH_DTS=true` only when declaration watching is required.
- Run `pnpm build:test` (not plain `pnpm build`) before `pnpm e2e`: it bakes `SB_RSBUILD_TEST_MINIMAL_DEV=true` into `dist/` as an Rslib build-time define, disabling HMR and lazy compilation — the state CI's e2e runs against. That state is fragile, not durable: every full build deletes `dist/` first, and every builder build or watch run re-injects the define only when the env var is set for that run, so starting root `pnpm dev` after `build:test` silently strips it. Only `packages/builder-rsbuild` reads the flag — rebuilding any other package mid-loop is harmless; after editing `builder-rsbuild` itself, re-run `pnpm build:test`. After e2e, run `pnpm build` to restore a normal `dist/`, and never diagnose an "HMR is broken" report against a `build:test` output.
- Run e2e tests for a specific sandbox: `pnpm e2e <sandbox>.spec.ts` (specs live in `e2e/tests/`, one per sandbox). First run needs the browser runtime: `pnpm exec playwright install chromium`.
- Debugging: reproduce locally, then inspect the DOM with your browser-automation tooling — the Storybook preview is an iframe.

## Testing discipline

- Test observable behavior at the narrowest existing public or module boundary. Never extract helpers, add hooks, or expose test-only exports solely to make an isolated unit test possible.
- Treat `src/` source text as private: do not write tests that read source files with regexes, string matches, or snapshots to pin implementation shape. Inspecting built `dist/` outputs or generated manifests is fine.
- Avoid test bloat: when a sandbox build or e2e spec already proves a user-facing contract, do not stack redundant source-coupled unit tests on top of it, and do not add reflexive tests for pure deletions or already-covered refactors.
- Keep test doubles strict and assertions structural: stubs must fail loudly on unexpected calls rather than silently succeeding, and assertions should verify structured contracts rather than brittle wording.

## Verification standards

- `pnpm check`, a successful build, or mocked unit tests alone do not prove a runtime fix works or that built `.d.ts` files work for external `strict` consumers.
- Follow **Flip-and-Verify** for bug fixes: observe the failure before the fix, then observe the pass with the fix applied, and capture that delta in a regression test.
- For changes to `packages/*/src/`, run a real sandbox build or targeted `pnpm e2e <sandbox>.spec.ts` against freshly built `dist/`. For changes to `exports`, `files`, `build-config.ts`, or dependency classifications, verify with `SB_PUBLISH_CHECK=true pnpm build` and (when workspace symlinks could mask leaked `devDependencies`) an external `pnpm pack` `.tgz` probe.
