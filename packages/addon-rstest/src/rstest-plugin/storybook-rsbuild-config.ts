import {
  loadConfig,
  type RsbuildConfig,
  type RsbuildPlugin,
  type RsbuildPlugins,
} from '@rsbuild/core'
import type { RstestExposeAPI } from '@rstest/core'
import {
  type BuilderOptions,
  pickRsbuildEnvironment,
  stripInheritedConfig,
} from 'storybook-builder-rsbuild'
import { getBuilderOptions } from 'storybook/internal/common'
import type { Options } from 'storybook/internal/types'

const IGNORED_DOCGEN_PLUGINS = new Set([
  'storybook:react-docgen-typescript',
  'storybook:vue-docgen',
  'storybook:vue-component-meta',
])

const IGNORED_DOCS_PLUGINS = new Set(['storybook:mdx-plugin'])

type PluginEntry = NonNullable<RsbuildPlugins>[number]

export async function flattenRsbuildPlugins(
  plugins: RsbuildPlugins | undefined,
): Promise<RsbuildPlugin[]> {
  if (!plugins) {
    return []
  }
  const result: RsbuildPlugin[] = []
  const visit = async (entry: PluginEntry): Promise<void> => {
    const resolved = await entry
    if (!resolved) {
      return
    }
    if (Array.isArray(resolved)) {
      for (const nested of resolved) {
        await visit(nested)
      }
      return
    }
    result.push(resolved)
  }
  for (const entry of plugins) {
    await visit(entry)
  }
  return result
}

export function filterStorybookPlugins(
  plugins: RsbuildPlugin[],
  disableAddonDocs: boolean,
): RsbuildPlugin[] {
  const seen = new Set<string>()
  return plugins.filter((plugin) => {
    if (IGNORED_DOCGEN_PLUGINS.has(plugin.name)) {
      return false
    }
    if (disableAddonDocs && IGNORED_DOCS_PLUGINS.has(plugin.name)) {
      return false
    }
    if (seen.has(plugin.name)) {
      return false
    }
    seen.add(plugin.name)
    return true
  })
}

export function collectExplicitPluginNames(
  plugins: unknown,
  ignoredSetupFns: WeakSet<object>,
): Set<string> {
  const names = new Set<string>()
  const visit = (entry: unknown) => {
    if (!entry || typeof entry !== 'object') {
      return
    }
    if (Array.isArray(entry)) {
      for (const item of entry) {
        visit(item)
      }
      return
    }
    const candidate = entry as { name?: unknown; setup?: unknown }
    if (
      typeof candidate.name === 'string' &&
      typeof candidate.setup === 'function' &&
      !ignoredSetupFns.has(candidate.setup)
    ) {
      names.add(candidate.name)
    }
  }
  visit(plugins)
  return names
}

export function wrapForwardedPlugins(
  plugins: RsbuildPlugin[],
): RsbuildPlugin[] {
  // Function references survive Rstest's `clonePlainConfig` inside `getRstestConfig()`,
  // letting us distinguish forwarded Storybook plugins from explicit user plugins in `rstest.config.*`.
  const forwardedSetupFns = new WeakSet<object>()

  return plugins.map((plugin) => {
    const wrappedSetup: RsbuildPlugin['setup'] = (api) => {
      const rstestApi = api.useExposed<RstestExposeAPI>('rstest')
      const explicitUserPlugins = collectExplicitPluginNames(
        rstestApi?.getRstestConfig().plugins,
        forwardedSetupFns,
      )
      if (explicitUserPlugins.has(plugin.name)) {
        return
      }
      return plugin.setup(api)
    }
    forwardedSetupFns.add(wrappedSetup)
    return {
      ...plugin,
      setup: wrappedSetup,
    }
  })
}

/**
 * Strips top-level and environment fields that conflict with Rstest's runner
 * compilation and browser dev server.
 */
export function sanitizeStorybookRsbuildConfig(
  config: RsbuildConfig,
): RsbuildConfig {
  const clone: RsbuildConfig = {
    ...config,
    ...(config.source && { source: { ...config.source } }),
    ...(config.output && { output: { ...config.output } }),
    ...(config.tools && { tools: { ...config.tools } }),
  }

  delete clone.plugins
  delete clone.environments
  delete clone.html
  delete clone.server
  delete clone.dev

  if (clone.source) {
    delete clone.source.entry
  }
  if (clone.output) {
    delete clone.output.distPath
    delete clone.output.filename
    delete clone.output.cleanDistPath
    delete clone.output.externals
    delete clone.output.assetPrefix
    delete clone.output.target
  }
  if (clone.tools) {
    delete clone.tools.htmlPlugin
  }

  return clone
}

export async function loadStorybookRsbuildConfig({
  storybookOptions,
  projectRoot,
  disableAddonDocs,
}: {
  storybookOptions: Options
  projectRoot: string
  disableAddonDocs: boolean
}): Promise<{
  environmentConfig: RsbuildConfig
  plugins: RsbuildPlugin[]
}> {
  const builderOptions =
    await getBuilderOptions<BuilderOptions>(storybookOptions)
  const { content } = await loadConfig({
    cwd: projectRoot,
    path: builderOptions.rsbuildConfigPath,
  })

  const inherited = pickRsbuildEnvironment(content, {
    environment: builderOptions.environment,
    source: 'the loaded Rsbuild config',
  })
  stripInheritedConfig(inherited, 'the loaded Rsbuild config')

  const rsbuildFinalOptions: Options = {
    ...storybookOptions,
    build: {
      ...storybookOptions.build,
      test: {
        ...storybookOptions.build?.test,
        disableDocgen: true,
      },
    },
  }

  // Bridge RsbuildConfig across potentially distinct minor versions of `@rsbuild/core`.
  const finalConfig = await storybookOptions.presets.apply<RsbuildConfig>(
    'rsbuildFinal',
    inherited as unknown as RsbuildConfig,
    rsbuildFinalOptions,
  )

  const flattened = await flattenRsbuildPlugins(finalConfig.plugins)
  const filtered = filterStorybookPlugins(flattened, disableAddonDocs)
  const plugins = wrapForwardedPlugins(filtered)
  const environmentConfig = sanitizeStorybookRsbuildConfig(finalConfig)

  return { environmentConfig, plugins }
}
