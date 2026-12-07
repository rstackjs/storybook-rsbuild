import type { Rspack } from '@rsbuild/core'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'

// React-compat aliases emitted by `@rsbuild/plugin-preact` (and `@storybook/preact`'s
// `resolvedReact` via `addon-docs`), matching `@preact/preset-vite`, Preact's Webpack docs,
// and upstream's former `@storybook/preset-preact-webpack`. Pointing `react` / `react-dom` at
// the `preact/compat` directory preserves Rspack prefix matching for subpaths such as
// `react-dom/client`, `react-dom/server`, `react/jsx-dev-runtime`, and `react/compiler-runtime`.
const PREACT_COMPAT_ALIASES = {
  react: 'preact/compat',
  'react-dom/test-utils': 'preact/test-utils',
  'react-dom': 'preact/compat',
  'react/jsx-runtime': 'preact/jsx-runtime',
} as const

type CompatKey = keyof typeof PREACT_COMPAT_ALIASES

// Resolves bare targets for the known React-compat aliases relative to Storybook's config dir
// (`options.configDir`), so monorepos started with `--config-dir` find the app's `preact`.
// Rspack resolves bare alias targets per importer, and under pnpm Storybook's own packages
// (docs blocks, icons) cannot reach `preact`. Call it from a `tools.rspack` handler: the builder
// merges addon-docs' aliases there, after plugin hooks have run.
export function resolvePreactAliases(
  alias: Rspack.ResolveAlias | undefined,
  configDir: string,
) {
  if (!alias) {
    return
  }

  let preactRequire: NodeRequire | undefined
  const resolvedTargets = new Map<string, string | undefined>()

  const resolveDir = (bareTarget: string): string | undefined => {
    if (resolvedTargets.has(bareTarget)) {
      return resolvedTargets.get(bareTarget)
    }
    try {
      preactRequire ??= createRequire(resolve(configDir, 'package.json'))
      const dir = dirname(preactRequire.resolve(`${bareTarget}/package.json`))
      resolvedTargets.set(bareTarget, dir)
      return dir
    } catch {
      resolvedTargets.set(bareTarget, undefined)
      return undefined
    }
  }

  for (const [key, bareTarget] of Object.entries(PREACT_COMPAT_ALIASES) as [
    CompatKey,
    string,
  ][]) {
    const current = alias[key]
    if (current === bareTarget) {
      const resolved = resolveDir(bareTarget)
      if (resolved) {
        alias[key] = resolved
      }
    } else if (Array.isArray(current) && current.includes(bareTarget)) {
      const resolved = resolveDir(bareTarget)
      if (resolved) {
        alias[key] = current.map((entry) =>
          entry === bareTarget ? resolved : entry,
        )
      }
    }
  }
}
