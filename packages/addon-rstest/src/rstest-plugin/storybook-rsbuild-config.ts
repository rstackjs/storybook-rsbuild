import {
  loadConfig,
  type RsbuildConfig,
  type RsbuildPlugin,
  type RsbuildPlugins,
  type Rspack,
} from '@rsbuild/core'
import type { RstestExposeAPI } from '@rstest/core'
import { existsSync } from 'node:fs'
import { isAbsolute, resolve } from 'pathe'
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

function toAliasRecord(
  alias: unknown,
): Record<string, string | false | string[]> | undefined {
  if (!alias || typeof alias !== 'object') {
    return undefined
  }
  if (Array.isArray(alias)) {
    const record: Record<string, string | false | string[]> = {}
    for (const entry of alias) {
      if (
        entry &&
        typeof entry === 'object' &&
        'name' in entry &&
        typeof entry.name === 'string' &&
        'alias' in entry
      ) {
        record[entry.name] = entry.alias as string | false | string[]
      }
    }
    return record
  }
  return alias as Record<string, string | false | string[]>
}

/**
 * Merges only module rules, resolve aliases, and plugins from Storybook's
 * `webpack` preset (such as `@storybook/addon-docs` MDX loader/aliases) without
 * disturbing Rstest's `entry` or `output` configuration.
 */
export function applyWebpackPresetConfig(
  rspackConfig: Rspack.Configuration,
  webpackConfig: Rspack.Configuration,
  {
    addRules,
    appendPlugins,
  }: {
    addRules: (rules: Rspack.RuleSetRule | Rspack.RuleSetRule[]) => void
    appendPlugins: (
      plugins:
        | Rspack.RspackPluginInstance
        | Rspack.RspackPluginFunction
        | Array<Rspack.RspackPluginInstance | Rspack.RspackPluginFunction>,
    ) => void
  },
): void {
  const presetRules = webpackConfig.module?.rules?.filter(
    (rule): rule is Rspack.RuleSetRule =>
      Boolean(rule && typeof rule === 'object'),
  )
  if (presetRules && presetRules.length > 0) {
    addRules(presetRules)
  }

  const presetAlias = toAliasRecord(webpackConfig.resolve?.alias)
  if (presetAlias && Object.keys(presetAlias).length > 0) {
    const existingAlias = toAliasRecord(rspackConfig.resolve?.alias)
    rspackConfig.resolve ??= {}
    rspackConfig.resolve.alias = {
      ...presetAlias,
      ...existingAlias,
    }
  }

  const presetPlugins = webpackConfig.plugins?.filter(
    (
      plugin,
    ): plugin is Rspack.RspackPluginInstance | Rspack.RspackPluginFunction =>
      Boolean(plugin),
  )
  if (presetPlugins && presetPlugins.length > 0) {
    appendPlugins(presetPlugins)
  }
}

async function loadInheritedRsbuildConfig({
  projectRoot,
  workingDir,
  rsbuildConfigPath,
}: {
  projectRoot: string
  workingDir: string
  rsbuildConfigPath?: string
}): Promise<RsbuildConfig> {
  const resolvedProjectRoot = resolve(projectRoot)
  const resolvedWorkingDir = resolve(workingDir)

  if (rsbuildConfigPath) {
    const cwd =
      !isAbsolute(rsbuildConfigPath) &&
      existsSync(resolve(resolvedProjectRoot, rsbuildConfigPath))
        ? resolvedProjectRoot
        : resolvedWorkingDir
    const { content } = await loadConfig({
      cwd,
      path: rsbuildConfigPath,
    })
    return content
  }

  const fromProjectRoot = await loadConfig({ cwd: resolvedProjectRoot })
  if (fromProjectRoot.filePath || resolvedProjectRoot === resolvedWorkingDir) {
    return fromProjectRoot.content
  }

  const { content } = await loadConfig({ cwd: resolvedWorkingDir })
  return content
}

export async function loadStorybookRsbuildConfig({
  storybookOptions,
  projectRoot,
  workingDir = process.cwd(),
  disableAddonDocs,
}: {
  storybookOptions: Options
  projectRoot: string
  workingDir?: string
  disableAddonDocs: boolean
}): Promise<{
  environmentConfig: RsbuildConfig
  plugins: RsbuildPlugin[]
  webpackConfig?: Rspack.Configuration
}> {
  const builderOptions =
    await getBuilderOptions<BuilderOptions>(storybookOptions)
  const content = await loadInheritedRsbuildConfig({
    projectRoot,
    workingDir,
    rsbuildConfigPath: builderOptions.rsbuildConfigPath,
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

  const webpackConfig = disableAddonDocs
    ? undefined
    : await storybookOptions.presets.apply<Rspack.Configuration>(
        'webpack',
        {},
        rsbuildFinalOptions,
      )

  const flattened = await flattenRsbuildPlugins(finalConfig.plugins)
  const filtered = filterStorybookPlugins(flattened, disableAddonDocs)
  const plugins = wrapForwardedPlugins(filtered)
  const environmentConfig = sanitizeStorybookRsbuildConfig(finalConfig)

  return { environmentConfig, plugins, webpackConfig }
}
