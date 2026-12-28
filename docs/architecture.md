# Architecture & Cross-Package Boundaries

Enduring cross-package seams and design trade-offs that cannot be inferred from a single file. Upstream porting rules live in [upstream-port.md](upstream-port.md).

## Config pipeline & runtime invariants

- **Composition order**: two stages. First, `getConfig` builds the Rsbuild config: `loadConfig` (`rsbuild.config.*`) → `pickRsbuildEnvironment` → `stripInheritedConfig` (15 app-only paths) → builder defaults (`iframe-rsbuild.config.ts`, which applies the `webpack` preset and registers the builder's `tools.rspack` callback) → `rsbuildFinal` chain (framework presets, integration addons — including `addon-rslib`'s post-strip `modifyLibRsbuildConfig`, user `main.ts` last; explicit hooks after stripping are the escape hatches to restore stripped fields) → `pluginStorybookMock` appended after user `rsbuildFinal`. Second, `createRsbuild` resolves `tools.rspack` callbacks, where the builder's callback merges the `webpack` preset and runs `webpackAddons`' `webpackFinal` (`webpackFinal` only; other preset hooks ignored).
- **First-party `@internal` contracts**: `stripInheritedConfig` and `pickRsbuildEnvironment` (`storybook-builder-rsbuild`) and `rslibConfigToRsbuildConfig` (`storybook-addon-rslib`) exist for first-party package sharing (e.g. `addon-rstack`). They are not public user APIs and must stay out of user docs.
- **Builder / Framework / Addon boundaries**: every `framework-*` `core` preset must preserve incoming `config`, forward `frameworkOptions.builder` into `core.builder.options`, and resolve builder/renderer paths via `fileURLToPath(import.meta.resolve(...))`. Frameworks intentionally do not auto-register `@rsbuild/plugin-{react,preact,vue}`; `rsbuild-plugin-react-native-web` stays Storybook-agnostic and leaves the `react-native` alias to the framework/user; `storybook-addon-rstack` intentionally omits `addon-rslib`'s `modify*` hooks in favor of `rsbuildFinal`.
- **Preview hosting & flat output**: `storybook dev` mounts Rsbuild onto Storybook's HTTP server via middleware, `connectWebSocket`, and `afterListen()` instead of listening on a user-facing port, so inherited `dev.client` must be stripped. Flat output (`distPath.{js,jsAsync,css,cssAsync} = ''`) with `assetPrefix: ''` is load-bearing for relative URL resolution in subpaths, workers, and CSS `url()`.

## Multi-surface parity checklist

When changing builder options, public types, inherited-config stripping, or peer ranges, check all affected surfaces in one pass:

| Surface               | What to align                                                                                                                                        |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frameworks (6)        | `html`, `preact`, `react`, `react-native-web`, `vue3`, `web-components` (`types.ts`, `preset.ts`, peers, root `tests/*.test.ts`)                     |
| Integration addons    | `addon-rslib`, `addon-rstack`, and external compatibility contract with `@modern-js/storybook-addon`                                                 |
| Build & runtime modes | `storybook dev` (HMR, `lazyCompilation`, MSW auto-disable), `storybook build` (flat output, `--stats-json`), headless `changeDetectionAdapter`       |
| Tracking, docs, & e2e | `.agents/skills/storybook-check/manifest.json`, `website/docs/{en,zh}/` (`<PeerRange>`, `<ApiMeta>`), matching `sandboxes/*` & `e2e/tests/*.spec.ts` |

## Local-only TypeScript guardrails

Applies **only to local-only code** (`addon-*`, `rsbuild-plugin-react-native-web`, `inherited-config.ts`, `scripts/`, `tests/`). Files mapped in `.agents/skills/storybook-check/manifest.json` are exempt — pure upstream parity ([upstream-port.md](upstream-port.md)) takes precedence over local cleanup.

- `@typescript-eslint/no-explicit-any` and `no-unsafe-*` are off in `rstack.config.ts`: self-police and never leak new `any` into exported APIs or config types (prefer `unknown` + narrowing or generics).
- Derive shared local option/config types from one canonical definition (`extends`, `Pick`, `Omit`, `Parameters`) instead of hand-copying type bags; avoid one-use wrapper abstractions.
- Keep built `.d.ts` bundles consumable under external `strict` + `skipLibCheck: false` without importing optional peer dependencies.
