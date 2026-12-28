# Architecture & Cross-Package Boundaries

Enduring cross-package seams and design trade-offs that cannot be inferred from a single file. Upstream porting rules live in [upstream-port.md](upstream-port.md).

## Config pipeline & runtime invariants

- **Composition order**: two stages. First, `getConfig` builds the Rsbuild config: `iframe-rsbuild.config.ts` evaluates the `webpack` preset and loads `webpackAddons`, runs `loadConfig` (`rsbuild.config.*`) → `pickRsbuildEnvironment` → `stripInheritedConfig` (15 app-only paths) → merges builder defaults (registering the builder's `tools.rspack` callback), then `index.ts` runs the `rsbuildFinal` chain (framework presets, integration addons — including `addon-rslib`'s post-strip `modifyLibRsbuildConfig`, user `main.ts` last; explicit hooks after stripping are the escape hatches to restore stripped fields) → appends `pluginStorybookMock` when a preview file exists. Second, when Rsbuild initializes Rspack configs (`createDevServer()`, `build()`, or headless `createCompiler()`), the builder's `tools.rspack` callback merges the `webpack` preset result and runs `webpackAddons`' `webpackFinal` (`webpackFinal` only; other preset hooks ignored).
- **First-party internal contracts**: `stripInheritedConfig`, `pickRsbuildEnvironment`, and `pluginStorybookMock` (`storybook-builder-rsbuild`) and `rslibConfigToRsbuildConfig` (`storybook-addon-rslib`) exist for first-party package sharing (e.g. `addon-rstack`, `addon-rstest`). They are not public user APIs and must stay out of user docs.
- **Builder / Framework / Addon boundaries**: every `framework-*` `core` preset must preserve incoming `config`, forward `frameworkOptions.builder` into `core.builder.options`, and resolve builder/renderer paths via `fileURLToPath(import.meta.resolve(...))`. Frameworks intentionally do not auto-register `@rsbuild/plugin-{react,preact,vue}`; `rsbuild-plugin-react-native-web` stays Storybook-agnostic and leaves the `react-native` alias to the framework/user; `storybook-addon-rstack` intentionally omits `addon-rslib`'s `modify*` hooks in favor of `rsbuildFinal`.
- **Preview hosting & flat output**: `storybook dev` mounts Rsbuild onto Storybook's HTTP server via middleware, `connectWebSocket`, and `afterListen()` instead of listening on a user-facing port, so inherited `dev.client` must be stripped. Flat output (`distPath.{js,jsAsync,css,cssAsync} = ''`) with `assetPrefix: ''` is load-bearing for relative URL resolution in subpaths, workers, and CSS `url()`.
- **Layer ownership**: `builder-rsbuild` stays framework-agnostic — never branch on specific framework or renderer names in shared builder or addon code. Frameworks extend via preset hooks (`rsbuildFinal`, `core.builder.options`) and inherit renderer behavior from `@storybook/<renderer>` instead of re-implementing or vendoring it.
- **Public vs. `@internal` API evolution**: an in-repo caller search never proves a change to exported types, options, or entry points is safe for external consumers (including `@modern-js/storybook-addon` and consumers without workspace hoisting). For `@internal` cross-package contracts, migrate every in-repo caller and delete the old path in the same PR instead of leaving compatibility shims.

## Multi-surface parity checklist

When changing builder options, public types, inherited-config stripping, or peer ranges, check all affected surfaces in one pass:

| Surface               | What to align                                                                                                                                        |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frameworks (7)        | `html`, `nextjs`, `preact`, `react`, `react-native-web`, `vue3`, `web-components` (`types.ts`, `preset.ts`, peers, root `tests/*.test.ts`)           |
| Integration addons    | `addon-rslib`, `addon-rstack`, and external compatibility contract with `@modern-js/storybook-addon`                                                 |
| Build & runtime modes | `storybook dev` (HMR, `lazyCompilation`, MSW auto-disable), `storybook build` (flat output, `--stats-json`), headless `changeDetectionAdapter`       |
| Tracking, docs, & e2e | `.agents/skills/storybook-check/manifest.json`, `website/docs/{en,zh}/` (`<PeerRange>`, `<ApiMeta>`), matching `sandboxes/*` & `e2e/tests/*.spec.ts` |

## Local-only authoring & comments

Applies **only to local-only code** (`addon-*`, `rsbuild-plugin-react-native-web`, `inherited-config.ts`, `scripts/`, `tests/`). Files mapped in `.agents/skills/storybook-check/manifest.json` are exempt — pure upstream parity ([upstream-port.md](upstream-port.md)) takes precedence over local cleanup.

- **Verify bundler and runtime assumptions empirically**: before designing around or documenting how Rsbuild, Rspack, Rslib, or Storybook behaves, prove the assumption with a focused throwaway probe (or `DEBUG=rsbuild`) rather than reasoning from webpack/Vite memory.
- **Convergent, minimal fixes with fail-fast boundaries**: prefer platform primitives and upstream-aligned bridges over stacked workarounds, fragile regexes, custom parsers, speculative options, or coupling to undocumented internal paths. Validate explicit user options at entry boundaries and throw clearly on invalid explicit targets instead of silently ignoring them; trust parsed shapes internally.
- `@typescript-eslint/no-explicit-any` and the `any`-flow `no-unsafe-*` rules are off in `rstack.config.ts`: self-police and never leak new `any` into exported APIs or config types (prefer `unknown` + narrowing or generics).
- Derive shared local option/config types from one canonical definition (`extends`, `Pick`, `Omit`, `Parameters`) instead of hand-copying type bags; avoid one-use wrapper abstractions.
- Keep built `.d.ts` bundles consumable under external `strict` + `skipLibCheck: false` without importing optional peer dependencies.

### Comments & JSDoc

- **Default to zero comments (deletion test)**: if deleting a comment leaves no single-sentence unanswered question about a non-obvious invariant or trap, keep it deleted.
- **Audience & hygiene**: reserve `/** */` for exported public package APIs (and `@internal` markers); omit `@param`/`@returns` in TypeScript. Never write change narration, task justifications, or unlinked TODOs — every TODO must name its concrete unblock condition or tracked issue.
- **Upstream-port exception**: in `manifest.json`-mapped files, keep the upstream permalink citations and in-code divergence comments required by [upstream-port.md](upstream-port.md).
