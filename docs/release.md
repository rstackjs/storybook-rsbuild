# Release Workflow

1. Run `pnpm bump patch|minor|major` from `main` — always pass the release level. `confirm: false` in `bump.config.ts` only skips the trailing "Bump?" confirmation; with no `release` pinned, a bare `pnpm bump` opens an interactive version prompt that hangs a non-TTY shell. The other behavior (commit message format, files to update, tag/push opt-out) is pinned in `bump.config.ts` — do not override it via CLI flags.
2. Push the resulting version commit to `origin/main` directly. This is the pre-approved `git push` exception in the root AGENTS.md "Ask first" list — do not ask again.
3. Wait for the CI run triggered by that push on `main` to go green before dispatching `Release`. The `Release` workflow runs no lint, type-check, test, or e2e — its only build is each package's `prepare` script firing during `pnpm install --frozen-lockfile` (a full package build, including the `exports` rewrite described in [project-structure.md](project-structure.md)) — so that CI run is the only gate between the version commit and npm, and a `prepare` failure on the release runner surfaces as an install failure.
4. Do **not** create or push tags locally. The `Release` GitHub Actions workflow (`workflow_dispatch`) reads the version from `packages/builder-rsbuild/package.json`, creates the tag, publishes to npm with the selected `npm_tag`, and generates the GitHub release.
   - The workflow rejects a prerelease version with `npm_tag: latest` and a stable version with any other tag before it creates the tag or publishes.
   - The tag is pushed **before** `pnpm -r publish` runs — an existing `vX.Y.Z` tag is not proof the packages published; verify on npm. Re-dispatching after a failed publish requires deleting the remote tag first (checkout uses `fetch-depth: 0`, so the stale tag makes the `git tag` step fail with "already exists").
   - `pnpm -r publish` publishes every non-private workspace member, and the workspace globs `sandboxes/**`, `scripts/**`, and `website` — any new workspace member outside `packages/` must set `"private": true` (enforced by `pnpm check-package-metadata` in CI).

## Prerelease

On the target release branch (e.g. a next-major branch or `main`), run `pnpm bump <x.y.z-beta.0>` (later betas: `pnpm bump prerelease`; graduating to stable: `pnpm bump <x.y.z>`), push the version commit, and wait for the CI run on that branch to go green. Dispatch `Release` with "Use workflow from" set to that branch and `npm_tag: beta` (or `alpha`/`rc`/`canary`).
