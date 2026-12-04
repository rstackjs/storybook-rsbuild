import type { Rspack } from '@rsbuild/core'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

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

  let preactRoot: string | undefined
  const toAbsolute = (value: AliasValue): AliasValue => {
    if (typeof value !== 'string' || !BARE_PREACT_REQUEST.test(value)) {
      return value
    }
    preactRoot ??= dirname(
      createRequire(join(configDir, 'package.json')).resolve(
        'preact/package.json',
      ),
    )
    return join(preactRoot, value.slice('preact'.length))
  }

  try {
    for (const [key, value] of Object.entries(alias)) {
      alias[key] = Array.isArray(value)
        ? value.map(toAbsolute)
        : toAbsolute(value)
    }
  } catch {
    // No preact resolvable from the config dir: keep Rspack's own resolution.
  }
}
