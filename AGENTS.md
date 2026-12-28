# AGENTS.md

storybook-rsbuild is a pnpm monorepo providing an Rsbuild-powered Storybook builder, framework packages, and addons.

## Always

- Use **pnpm** — never `npm` or `yarn`.
- Use **Rstack CLI** for formatting, import organization, and linting — never invoke Prettier or ESLint directly. `rs fmt` auto-sorts imports through `prettier-plugin-organize-imports`; never sort them manually.
- Use **Rstest** for unit testing.
- **Rebuild before sandbox or e2e**: sandboxes and e2e consume built `packages/*/dist`, not `src/`. Rebuild affected packages (`pnpm --filter ./packages/<dir> build`) before trusting a sandbox check, and run `pnpm build:test` (not plain `pnpm build`) before `pnpm e2e` — see [docs/testing.md](docs/testing.md).
- Name directories, files, and packages in **kebab-case**. Exempt: tool-mandated names (e.g. Rspress `_nav.json` / `_meta.json`), upstream-ported filenames, test fixture components, and the camelCase helpers in `e2e/utils/` and `tests/helpers/`.
- Propose a short plan before executing a complex refactor.

## Commands

```bash
pnpm exec rs fmt path/to/file.tsx          # format a single file (preferred)
pnpm exec rs lint path/to/file.tsx         # lint a single file (preferred)
pnpm exec rs test path/to/file.test.ts     # run tests for a single file (preferred)
pnpm check                                  # lint + type check + formatting check
```

## Ask first

- `git push` — sole exception: the version commit of a **user-initiated** release (see [docs/release.md](docs/release.md)).
- Adding a new dependency (running `pnpm install` itself needs no prompt — see [docs/dependencies.md](docs/dependencies.md)).
- Deleting files or large code blocks.
- Full repo builds (root `pnpm build`, `pnpm build:test`, `pnpm build:sandboxes`) — except when validating changes before a push/PR or when a documented workflow requires it. Workspace-scoped builds (e.g. `pnpm --filter website build`) need no prompt.

## Before you start

| Before you...                                                                                                    | Read                                                                                                                |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Edit docs or copy under `website/`                                                                               | [website/AGENTS.md](website/AGENTS.md)                                                                              |
| Commit, push, or open/update a PR                                                                                | [docs/git-workflow.md](docs/git-workflow.md)                                                                        |
| Edit dependency manifests/lockfiles, or after `rebase` / `merge` / `stash pop`                                   | [docs/dependencies.md](docs/dependencies.md)                                                                        |
| Write or run unit tests, sandboxes, e2e, or verify a fix                                                         | [docs/testing.md](docs/testing.md)                                                                                  |
| Touch repo layout, package `exports` / `build-config.ts`, or `packages/*/src`                                    | [docs/project-structure.md](docs/project-structure.md)                                                              |
| Write local-only code/comments, or change cross-package seams, config pipeline, public types, or builder options | [docs/architecture.md](docs/architecture.md)                                                                        |
| Port or sync from upstream `storybookjs/storybook`, or audit drift                                               | [docs/upstream-port.md](docs/upstream-port.md), `storybook-sync` / `storybook-check` skills under `.agents/skills/` |
| Prepare or execute a release                                                                                     | [docs/release.md](docs/release.md)                                                                                  |

## Maintaining these instructions

- Keep this file to always-on rules and routing pointers; put topic detail in its single owning guide under `docs/` (or `website/AGENTS.md`) and remove both the doc and its pointer when a topic disappears.
- Write every guide as a clean current-state document — no revision history, changelogs, or machine-local paths (e.g. `~/Projects/...`). State principles and guardrails, not verbose step-by-step procedures or facts already obvious from code.
- Point to live config or code as the source of truth (e.g. `.github/workflows/ci.yaml`, `build-config.ts`, `rstack.config.ts`) instead of copying volatile lists or tables into prose.
- **Encode recurring lessons in structure**: when a correction repeats, prefer the strongest enforceable mechanism (unrepresentable type → lint/check script → canonical helper → runtime assertion → prose) and delete prose once a check enforces it.
