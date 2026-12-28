import type { RsbuildPlugin } from '@rsbuild/core'
import type { RstestExposeAPI } from '@rstest/core'
import { fileURLToPath } from 'node:url'
import { join, normalize, relative, resolve, sep } from 'pathe'
import picomatch from 'picomatch'
import sirv from 'sirv'
import { pluginStorybookMock } from 'storybook-builder-rsbuild'
import {
  findConfigFile,
  getInterpretedFile,
  HandledError,
  validateConfigurationFiles,
} from 'storybook/internal/common'
import {
  experimental_loadStorybook,
  mapStaticDir,
  Tag,
} from 'storybook/internal/core-server'
import { readConfig } from 'storybook/internal/csf-tools'
import { logger } from 'storybook/internal/node-logger'
import { MainFileMissingError } from 'storybook/internal/server-errors'
import { oneWayHash } from 'storybook/internal/telemetry'
import type { Options, StoriesEntry } from 'storybook/internal/types'
import { ADDON_NAME, PROJECT_ANNOTATIONS_VIRTUAL_ID } from '../constants'
import { computeIncludeStories, injectPreviewHtml } from './helpers'
import { generateProjectAnnotationsCode } from './project-annotations'
import { rstestTransform } from './rstest-transform'
import {
  applyWebpackPresetConfig,
  loadStorybookRsbuildConfig,
} from './storybook-rsbuild-config'
import type { ResolvedTagsFilter, UserOptions } from './types'

export type { StorybookTestOptions, TagsFilter, UserOptions } from './types'

const toArray = <T>(value: T | T[] | undefined): T[] => {
  if (value === undefined) {
    return []
  }
  return Array.isArray(value) ? value : [value]
}

async function extractTagsFromPreview(configDir: string): Promise<string[]> {
  const previewConfigPath = getInterpretedFile(
    join(resolve(configDir), 'preview'),
  )
  if (!previewConfigPath) {
    return []
  }
  const previewConfig = await readConfig(previewConfigPath)
  const tags =
    previewConfig.inspect(['tags']).kind === 'value'
      ? previewConfig.getValue(['tags'])
      : []
  if (!Array.isArray(tags) || !tags.every((tag) => typeof tag === 'string')) {
    throw new HandledError('Preview tags must be a static array of strings')
  }
  return tags
}

/**
 * Rstest / Rsbuild plugin that transforms Storybook stories into browser component tests.
 */
export const storybookTest = async (
  options: UserOptions = {},
): Promise<RsbuildPlugin[]> => {
  const workingDir = process.cwd()
  const configDir = options.configDir
    ? resolve(workingDir, options.configDir)
    : resolve(workingDir, '.storybook')
  const projectRoot = resolve(configDir, '..')
  const storybookUrl = options.storybookUrl ?? 'http://localhost:6006'
  const disableAddonDocs = options.disableAddonDocs ?? true
  const initialGlobals = options.initialGlobals ?? {}
  const tagsFilter: ResolvedTagsFilter = {
    include: options.tags?.include ?? [Tag.TEST],
    exclude: options.tags?.exclude ?? [],
    skip: options.tags?.skip ?? [],
  }

  try {
    await validateConfigurationFiles(configDir)
  } catch {
    throw new MainFileMissingError({
      location: configDir,
    })
  }

  const storybookOptions = await experimental_loadStorybook({
    configDir,
    packageJson: {},
    build: {
      test: {
        disableDocgen: true,
      },
    },
  } as Parameters<typeof experimental_loadStorybook>[0] & {
    build: Options['build']
  })
  const { presets } = storybookOptions

  const [
    stories,
    staticDirs,
    previewLevelTags,
    frameworkOptions,
    previewHead,
    previewBody,
    features,
    storybookEnv,
    {
      environmentConfig: storybookEnvironmentConfig,
      plugins: storybookPlugins,
      webpackConfig: storybookWebpackConfig,
    },
  ] = await Promise.all([
    presets.apply<StoriesEntry[]>('stories', []),
    presets.apply<Parameters<typeof mapStaticDir>[0][]>('staticDirs', []),
    extractTagsFromPreview(configDir),
    presets.apply<unknown>('frameworkOptions'),
    presets.apply<string | undefined>('previewHead'),
    presets.apply<string | undefined>('previewBody'),
    presets.apply<Record<string, unknown>>('features', {}),
    presets.apply<Record<string, string>>('env', {}),
    loadStorybookRsbuildConfig({
      storybookOptions,
      projectRoot,
      disableAddonDocs,
    }),
  ])

  const setupFilePath = normalize(
    fileURLToPath(import.meta.resolve(`${ADDON_NAME}/internal/setup-file`)),
  )
  const setupProjectAnnotationsPath = normalize(
    fileURLToPath(
      import.meta.resolve(
        `${ADDON_NAME}/internal/setup-file-with-project-annotations`,
      ),
    ),
  )
  const testUtilsPath = normalize(
    fileURLToPath(import.meta.resolve(`${ADDON_NAME}/internal/test-utils`)),
  )
  const globalSetupPath = options.storybookScript
    ? normalize(
        fileURLToPath(
          import.meta.resolve(`${ADDON_NAME}/internal/global-setup`),
        ),
      )
    : undefined

  const projectAnnotationsCode = await generateProjectAnnotationsCode({
    presets,
    configDir,
    projectRoot,
    disableAddonDocs,
  })
  const projectHash = oneWayHash(configDir)
  const virtualAnnotationsPath = resolve(
    workingDir,
    'node_modules/.cache/storybook-addon-rstest',
    `${projectHash}-project-annotations.js`,
  )

  let rstestRoot = workingDir
  let includeStories = computeIncludeStories(stories, configDir, rstestRoot)
  let isStoryMatch = picomatch(includeStories)

  const mainPlugin: RsbuildPlugin = {
    name: 'storybook:rstest-plugin',
    setup(api) {
      const rstestApi = api.useExposed<RstestExposeAPI>('rstest')
      if (rstestApi) {
        rstestApi.modifyRstestConfig((config) => {
          rstestRoot = config.root || workingDir
          includeStories = computeIncludeStories(stories, configDir, rstestRoot)
          isStoryMatch = picomatch(includeStories)

          const existingSetup = toArray(config.setupFiles)
          const requiredSetup = [setupFilePath, setupProjectAnnotationsPath]
          const mergedSetup = [
            ...requiredSetup.filter((file) => !existingSetup.includes(file)),
            ...existingSetup,
          ]

          const existingGlobalSetup = toArray(config.globalSetup)
          const mergedGlobalSetup =
            globalSetupPath && !existingGlobalSetup.includes(globalSetupPath)
              ? [...existingGlobalSetup, globalSetupPath]
              : existingGlobalSetup

          const existingExcludePatterns = Array.isArray(config.exclude)
            ? config.exclude
            : (config.exclude?.patterns ?? [])
          const excludeOverride =
            !Array.isArray(config.exclude) && config.exclude
              ? config.exclude.override
              : undefined
          const nextExcludePatterns = existingExcludePatterns.includes(
            '**/*.mdx',
          )
            ? existingExcludePatterns
            : [...existingExcludePatterns, '**/*.mdx']

          return {
            include: includeStories,
            exclude:
              excludeOverride !== undefined
                ? { patterns: nextExcludePatterns, override: excludeOverride }
                : nextExcludePatterns,
            setupFiles: mergedSetup,
            ...(mergedGlobalSetup.length > 0 && {
              globalSetup: mergedGlobalSetup,
            }),
            env: {
              ...storybookEnv,
              ...config.env,
              __STORYBOOK_URL__: storybookUrl,
              __RSTEST_INCLUDE_TAGS__: tagsFilter.include.join(','),
              __RSTEST_EXCLUDE_TAGS__: tagsFilter.exclude.join(','),
              __RSTEST_SKIP_TAGS__: tagsFilter.skip.join(','),
            },
          }
        })
      }

      api.modifyEnvironmentConfig({
        order: 'pre',
        handler(envConfig, { mergeEnvironmentConfig }) {
          if (envConfig.output?.target === 'node') {
            return envConfig
          }
          return mergeEnvironmentConfig(storybookEnvironmentConfig, envConfig)
        },
      })

      api.modifyEnvironmentConfig((envConfig, { mergeEnvironmentConfig }) => {
        if (envConfig.output?.target === 'node') {
          return mergeEnvironmentConfig(envConfig, {
            source: {
              define: {
                __STORYBOOK_URL__: JSON.stringify(storybookUrl),
                ...(options.storybookScript
                  ? {
                      __STORYBOOK_SCRIPT__: JSON.stringify(
                        options.storybookScript,
                      ),
                    }
                  : {}),
              },
            },
          })
        }

        return mergeEnvironmentConfig(envConfig, {
          resolve: {
            alias: {
              [PROJECT_ANNOTATIONS_VIRTUAL_ID]: virtualAnnotationsPath,
            },
          },
          source: {
            define: {
              FEATURES: JSON.stringify(features),
              __STORYBOOK_FEATURES__: JSON.stringify(features),
              __STORYBOOK_URL__: JSON.stringify(storybookUrl),
              __STORYBOOK_INITIAL_GLOBALS__: JSON.stringify(initialGlobals),
            },
          },
        })
      })

      api.modifyRspackConfig(
        (rspackConfig, { rspack, addRules, appendPlugins, target }) => {
          if (target === 'node') {
            return
          }

          rspackConfig.plugins ??= []
          rspackConfig.plugins.push(
            new rspack.experiments.VirtualModulesPlugin({
              [virtualAnnotationsPath]: projectAnnotationsCode,
            }),
          )

          if (disableAddonDocs) {
            addRules([
              {
                test: /\.mdx$/,
                type: 'javascript/auto',
              },
            ])
          } else if (storybookWebpackConfig) {
            applyWebpackPresetConfig(rspackConfig, storybookWebpackConfig, {
              addRules,
              appendPlugins,
            })
          }
        },
      )

      if (disableAddonDocs) {
        api.transform(
          {
            test: /\.mdx$/,
            order: 'pre',
          },
          () => ({
            code: 'export default {};',
          }),
        )
      }

      api.transform(
        {
          test: (resourcePath) => {
            if (resourcePath.endsWith('.mdx')) {
              return false
            }
            const rel = relative(rstestRoot, resourcePath).replaceAll(sep, '/')
            return isStoryMatch(rel)
          },
          order: 'pre',
        },
        async ({ code, resourcePath }) => {
          const transformed = await rstestTransform({
            code,
            fileName: resourcePath,
            configDir,
            stories,
            tagsFilter,
            previewLevelTags,
            testUtilsPath,
          })
          return {
            code: transformed.code,
            map: transformed.map as any,
          }
        },
      )

      api.modifyHTML((html) =>
        injectPreviewHtml(html, {
          frameworkOptions,
          previewHead,
          previewBody,
        }),
      )

      api.onBeforeStartDevServer(({ server }) => {
        for (const staticDir of staticDirs) {
          try {
            const { staticPath, targetEndpoint } = mapStaticDir(
              staticDir,
              configDir,
            )
            server.middlewares.use(
              targetEndpoint,
              sirv(staticPath, {
                dev: true,
                etag: true,
                extensions: [],
              }),
            )
          } catch (error) {
            const label =
              typeof staticDir === 'string'
                ? staticDir
                : JSON.stringify(staticDir)
            logger.warn(
              `[${ADDON_NAME}] Failed to serve staticDir "${label}": ${error instanceof Error ? error.message : String(error)}`,
            )
          }
        }
      })
    },
  }

  const plugins: RsbuildPlugin[] = [...storybookPlugins, mainPlugin]

  const previewConfigPath = findConfigFile('preview', configDir)
  if (previewConfigPath) {
    // Bridge RsbuildPlugin across potentially distinct minor versions of `@rsbuild/core`.
    const mockPlugin = pluginStorybookMock({
      previewConfigPath,
    }) as unknown as RsbuildPlugin
    plugins.push({
      ...mockPlugin,
      setup(api) {
        const rstestApi = api.useExposed<RstestExposeAPI>('rstest')
        if (rstestApi && !rstestApi.getRstestConfig().browser?.enabled) {
          return
        }
        return mockPlugin.setup(api)
      },
    })
  }

  return plugins
}

export default storybookTest
