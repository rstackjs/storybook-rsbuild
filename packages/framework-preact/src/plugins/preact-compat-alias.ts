import type { Rspack } from '@rsbuild/core'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

const BARE_PREACT_REQUEST = /^preact(?=\/|$)/

type AliasValue = string | false

// Points bare `preact/...` alias targets (from @storybook/preact's resolvedReact via addon-docs, and from
// @rsbuild/plugin-preact) at the preact resolvable from the Storybook config dir, so monorepos started with
// `--config-dir` find the app's preact. Rspack resolves a bare alias target per importer, and under pnpm
// Storybook's own packages (docs blocks, icons) cannot reach preact. Call it from a `tools.rspack`
// handler: the builder merges addon-docs' aliases there, after plugin hooks have run.
export function resolvePreactAliases(
  alias: Rspack.ResolveAlias | undefined,
  configDir: string,
) {
  if (!alias) {
    return
  }

  let preactRequire: NodeRequire | undefined
  let preactRoot: string | null | undefined
  const toAbsolute = (value: AliasValue): AliasValue => {
    if (typeof value !== 'string' || !BARE_PREACT_REQUEST.test(value)) {
      return value
    }
    if (preactRoot === undefined) {
      try {
        preactRequire = createRequire(resolve(configDir, 'package.json'))
        preactRoot = dirname(preactRequire.resolve('preact/package.json'))
      } catch {
        // No preact resolvable from the config dir: keep Rspack's own resolution.
        preactRoot = null
      }
    }
    if (!preactRoot || !preactRequire) {
      return value
    }

    // Prefer an on-disk directory/file so prefix aliases like `react-dom` -> `<preact>/compat`
    // keep matching subpaths (`react-dom/client`). Fall back to package exports resolution for
    // virtual export targets like `preact/jsx-dev-runtime` that have no matching path on disk.
    const candidate = join(preactRoot, value.slice('preact'.length))
    if (existsSync(candidate)) {
      return candidate
    }
    try {
      return preactRequire.resolve(value)
    } catch {
      return value
    }
  }

  for (const [key, value] of Object.entries(alias)) {
    alias[key] = Array.isArray(value)
      ? value.map(toAbsolute)
      : toAbsolute(value)
  }
}
