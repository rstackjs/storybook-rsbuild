import type { Rspack } from '@rsbuild/core'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

const BARE_PREACT_REQUEST = /^preact(?=\/|$)/

type AliasValue = string | false

const isBarePreactRequest = (value: AliasValue): value is string =>
  typeof value === 'string' && BARE_PREACT_REQUEST.test(value)

function loadPreactContext(configDir: string) {
  try {
    const require = createRequire(resolve(configDir, 'package.json'))
    const root = dirname(require.resolve('preact/package.json'))
    return { require, root }
  } catch {
    // No preact resolvable from the config dir: keep Rspack's own resolution.
    return null
  }
}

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

  const entries = Object.entries(alias)
  const hasBarePreact = entries.some(([, value]) =>
    Array.isArray(value)
      ? value.some(isBarePreactRequest)
      : isBarePreactRequest(value),
  )
  if (!hasBarePreact) {
    return
  }

  const preact = loadPreactContext(configDir)
  if (!preact) {
    return
  }

  const toAbsolute = (value: AliasValue): AliasValue => {
    if (!isBarePreactRequest(value)) {
      return value
    }

    // Prefer an on-disk directory/file so prefix aliases like `react-dom` -> `<preact>/compat`
    // keep matching subpaths (`react-dom/client`). Fall back to package exports resolution for
    // virtual export targets like `preact/jsx-dev-runtime` that have no matching path on disk.
    const candidate = join(preact.root, value.slice('preact'.length))
    if (existsSync(candidate)) {
      return candidate
    }
    try {
      return preact.require.resolve(value)
    } catch {
      return value
    }
  }

  for (const [key, value] of entries) {
    alias[key] = Array.isArray(value)
      ? value.map(toAbsolute)
      : toAbsolute(value)
  }
}
