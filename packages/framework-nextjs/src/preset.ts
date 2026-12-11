import { mergeRsbuildConfig } from '@rsbuild/core'
import {
  PLUGIN_NODE_POLYFILL_NAME,
  pluginNodePolyfill,
} from '@rsbuild/plugin-node-polyfill'
import { ReactRefreshRspackPlugin } from '@rspack/plugin-react-refresh'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, resolve as resolvePath } from 'node:path'
import { fileURLToPath } from 'node:url'
import { rsbuildFinal as reactRsbuildFinal } from 'storybook-react-rsbuild/preset'
import { logger } from 'storybook/internal/node-logger'
import type { PresetProperty } from 'storybook/internal/types'
import type { FrameworkOptions, StorybookConfig } from './types'
import { loadNextBuildData } from './utils/next-config'
import { checkPostcssConfig } from './utils/postcss-preflight'
import {
  buildAliasLayers,
  buildTranspilePackagePattern,
  isNextCompiledDirnameWarning,
  makeBarrelRule,
  makeFontRule,
  NODE_BUILTINS_FALLBACK,
  resolveNodeProtocolRequest,
  rulesHandleLess,
  rulesHandleSass,
  TARGET_CSS_RE,
  withRuntimeUrlFilter,
} from './utils/preset-helpers'

const resolve = (id: string) => fileURLToPath(import.meta.resolve(id))

const BUILDER_PATH = resolve('storybook-builder-rsbuild')
const RENDERER_PATH = resolve('@storybook/react/preset')
const PREVIEW_PATH = resolve('storybook-nextjs-rsbuild/preview')
const NEXT_IMAGE_MOCK = resolve('storybook-nextjs-rsbuild/next-image-mock')
const NEXT_LEGACY_IMAGE_MOCK = resolve(
  'storybook-nextjs-rsbuild/next-legacy-image-mock',
)
const NEXT_IMAGE_LOADER_STUB = resolve(
  'storybook-nextjs-rsbuild/next-image-loader-stub',
)
const HEADERS_MOCK = resolve('storybook-nextjs-rsbuild/headers.mock')
const NAVIGATION_MOCK = resolve('storybook-nextjs-rsbuild/navigation.mock')
const ROUTER_MOCK = resolve('storybook-nextjs-rsbuild/router.mock')
const CACHE_MOCK = resolve('storybook-nextjs-rsbuild/cache.mock')
const LINK_MOCK = resolve('storybook-nextjs-rsbuild/link.mock')
const NEXT_SWC_LOADER = resolve('storybook-nextjs-rsbuild/next-swc-loader')
const FONT_LOADER = resolve(
  'storybook-nextjs-rsbuild/storybook-nextjs-font-loader',
)
const EMPTY_MODULE = resolve('storybook-nextjs-rsbuild/empty-module')
const STYLED_JSX_DIR = dirname(resolve('styled-jsx/package.json'))

export const core: PresetProperty<'core'> = async (config, options) => {
  const frameworkOptions = await options.presets.apply<FrameworkOptions | null>(
    'frameworkOptions',
  )
  return {
    ...config,
    builder: {
      name: BUILDER_PATH,
      options: frameworkOptions?.builder || {},
    },
    renderer: RENDERER_PATH,
  }
}

export const previewAnnotations: PresetProperty<'previewAnnotations'> = (
  entry = [],
) => [...entry, PREVIEW_PATH]

const NODE_PROTOCOL_RE = /^node:/

/**
 * Strips `node:` before Rspack's native scheme handler so bare builtins land on
 * `resolve.fallback` and `node:`-only builtins (`node:sqlite`, `node:test`) map
 * to `empty-module.cjs`.
 */
class StripNodeProtocolPlugin {
  apply(compiler: any) {
    const NormalModuleReplacementPlugin =
      compiler.webpack?.NormalModuleReplacementPlugin
    if (!NormalModuleReplacementPlugin) return
    new NormalModuleReplacementPlugin(NODE_PROTOCOL_RE, (resource: any) => {
      resource.request = resolveNodeProtocolRequest(
        resource.request,
        EMPTY_MODULE,
      )
    }).apply(compiler)
  }
}

const SASS_RE = /\.s[ac]ss(\?|$)/
const LESS_RE = /\.less(\?|$)/

// Static image extensions routed to the next-image-loader stub so
// `import img from './x.png'` yields `StaticImageData`. Deliberately excludes
// `.svg` so `@rsbuild/plugin-svgr` / custom SVG rules work cleanly.
const STATIC_IMAGE_RE = /\.(png|jpe?g|gif|webp|avif|ico|bmp)$/i
const CSS_ISSUER_RE = /\.(css|scss|sass|less)$/
const STATIC_IMAGE_FILENAME = 'static/media/[path][name][ext]'

const STYLE_PREFLIGHTS = [
  {
    label: 'Sass',
    re: SASS_RE,
    rulesHandle: rulesHandleSass,
    plugin: '@rsbuild/plugin-sass',
    call: 'pluginSass()',
  },
  {
    label: 'Less',
    re: LESS_RE,
    rulesHandle: rulesHandleLess,
    plugin: '@rsbuild/plugin-less',
    call: 'pluginLess()',
  },
] as const

/**
 * Emits a one-time actionable warning when a `.scss`/`.sass`/`.less` import is
 * encountered without `@rsbuild/plugin-sass` or `@rsbuild/plugin-less`.
 */
class StylePreflightPlugin {
  apply(compiler: any) {
    const checked = new Set<string>()
    compiler.hooks.normalModuleFactory.tap(
      'StorybookStylePreflight',
      (nmf: any) => {
        nmf.hooks.beforeResolve.tap('StorybookStylePreflight', (data: any) => {
          const request = data?.request ?? ''
          for (const arm of STYLE_PREFLIGHTS) {
            if (checked.has(arm.label) || !arm.re.test(request)) continue
            checked.add(arm.label)
            try {
              if (arm.rulesHandle(compiler.options?.module?.rules)) continue
              logger.warn(
                `Found a ${arm.label} import ("${request}") but no ${arm.label} ` +
                  'loader is configured. storybook-nextjs-rsbuild delegates the CSS ' +
                  `pipeline to Rsbuild, so ${arm.label} is opt-in: install ` +
                  `\`${arm.plugin}\` and add \`${arm.call}\` via \`rsbuildFinal\` in ` +
                  '.storybook/main.ts. See ' +
                  'https://storybook.rsbuild.rs/guide/framework/nextjs#sass--less',
              )
            } catch {
              // Diagnostics helper must never break module resolution.
            }
          }
        })
      },
    )
  }
}

export const rsbuildFinal: NonNullable<
  StorybookConfig['rsbuildFinal']
> = async (config, options) => {
  // Compose storybook-react-rsbuild first for react-docgen /
  // react-docgen-typescript and developmentModeForBuild support.
  const reactConfig = await reactRsbuildFinal(config, options)

  const frameworkOptions = await options.presets.apply<FrameworkOptions | null>(
    'frameworkOptions',
  )
  const nextConfigPath = frameworkOptions?.nextConfigPath

  const resolvedNextConfigPath = nextConfigPath
    ? isAbsolute(nextConfigPath)
      ? nextConfigPath
      : resolvePath(options.configDir ?? process.cwd(), nextConfigPath)
    : undefined

  const nextConfigDir = resolvedNextConfigPath
    ? dirname(resolvedNextConfigPath)
    : undefined
  const projectDir = resolvePath(nextConfigDir ?? process.cwd())

  const isDev = options.configType !== 'PRODUCTION'

  // Read-only PostCSS preflight: reject Next.js's array-of-strings shorthand
  // with an actionable fix before Rsbuild's postcss-load-config crashes.
  await checkPostcssConfig(projectDir, {
    extraSearchDirs: options.configDir ? [options.configDir] : [],
    env: isDev ? 'development' : 'production',
  })

  const buildData = await loadNextBuildData(projectDir, { dev: isDev })

  const projectRequire = createRequire(
    join(buildData.projectDir, 'package.json'),
  )
  const resolveFromProjectOrSelf = (id: string): string => {
    try {
      return projectRequire.resolve(id)
    } catch {
      return resolve(id)
    }
  }

  const storybookOverrideAliases = {
    'next/image$': NEXT_IMAGE_MOCK,
    'next/legacy/image$': NEXT_LEGACY_IMAGE_MOCK,
    'sb-original/next/image': resolveFromProjectOrSelf('next/image'),
    'sb-original/next/legacy/image':
      resolveFromProjectOrSelf('next/legacy/image'),
    'next/headers$': HEADERS_MOCK,
    'next/navigation$': NAVIGATION_MOCK,
    'next/router$': ROUTER_MOCK,
    'next/cache$': CACHE_MOCK,
    'next/link$': LINK_MOCK,
    'styled-jsx': STYLED_JSX_DIR,
    'styled-jsx/style': join(STYLED_JSX_DIR, 'style'),
    'styled-jsx/style.js': join(STYLED_JSX_DIR, 'style'),
  }

  const allAliases = buildAliasLayers(buildData.alias, storybookOverrideAliases)

  logger.info('Using Next.js SWC loader for JS/TS compilation')

  const nextFontRule = makeFontRule(FONT_LOADER, buildData.projectDir)
  const nextBarrelRule = makeBarrelRule([
    {
      loader: NEXT_SWC_LOADER,
      options: { ...buildData.clientSwcOptions, hasReactRefresh: false },
    },
  ])

  // Rsbuild (and reactRsbuildFinal's developmentModeForBuild) owns NODE_ENV.
  const nextDefines: Record<string, string> = { ...buildData.defines }
  delete nextDefines['process.env.NODE_ENV']

  const transpileInclude = buildData.transpilePackages.map(
    buildTranspilePackagePattern,
  )
  const userSetTsconfigPath = Boolean(reactConfig.source?.tsconfigPath)

  const hasNodePolyfillPlugin =
    Array.isArray(reactConfig.plugins) &&
    reactConfig.plugins.some(
      (p) =>
        p &&
        typeof p === 'object' &&
        'name' in p &&
        p.name === PLUGIN_NODE_POLYFILL_NAME,
    )
  const extraPlugins =
    buildData.fallbackNodePolyfills && !hasNodePolyfillPlugin
      ? [
          pluginNodePolyfill({
            // `storybook-builder-rsbuild` already registers `process` via
            // ProvidePlugin; only inject `Buffer` here to avoid duplicate
            // `process` providers.
            globals: {
              Buffer: true,
              process: false,
            },
            // Keep `StripNodeProtocolPlugin` in charge of `node:` imports so
            // `node:`-only builtins (`node:sqlite`, `node:test`) resolve to
            // `empty-module.cjs` instead of failing bare lookup.
            protocolImports: false,
          }),
        ]
      : []

  return mergeRsbuildConfig(reactConfig, {
    ...(extraPlugins.length > 0 ? { plugins: extraPlugins } : {}),
    source: {
      define: nextDefines,
      ...(transpileInclude.length > 0 ? { include: transpileInclude } : {}),
      ...(buildData.jsConfigPath && !userSetTsconfigPath
        ? { tsconfigPath: buildData.jsConfigPath }
        : {}),
    },
    resolve: {
      alias: allAliases,
    },
    tools: {
      cssLoader: (cssConfig) => {
        cssConfig.url = withRuntimeUrlFilter(cssConfig.url)
        cssConfig.import = withRuntimeUrlFilter(cssConfig.import)
        return cssConfig
      },
      bundlerChain: (
        chain,
        { CHAIN_ID, environment, isDev: isRsbuildDev, target },
      ) => {
        if (chain.module.rules.has(CHAIN_ID.RULE.CSS)) {
          chain.module.rule(CHAIN_ID.RULE.CSS).exclude.add(TARGET_CSS_RE)
        }
        if (chain.module.rules.has(CHAIN_ID.RULE.IMAGE)) {
          chain.module.rule(CHAIN_ID.RULE.IMAGE).exclude.add(STATIC_IMAGE_RE)
        }
        if (chain.module.rules.has(CHAIN_ID.RULE.JS)) {
          const jsRule = chain.module.rule(CHAIN_ID.RULE.JS)
          const jsMainId = (CHAIN_ID as { ONE_OF?: { JS_MAIN?: string } })
            .ONE_OF?.JS_MAIN
          const targetJsRule =
            jsMainId && jsRule.oneOfs.has(jsMainId)
              ? jsRule.oneOf(jsMainId)
              : jsRule

          const usingHMR =
            isDev &&
            isRsbuildDev &&
            environment.config.dev?.hmr !== false &&
            target === 'web' &&
            process.env.NODE_ENV !== 'production'

          targetJsRule
            .use(CHAIN_ID.USE.SWC)
            .loader(NEXT_SWC_LOADER)
            .options({
              ...buildData.clientSwcOptions,
              hasReactRefresh: usingHMR,
            })

          if (
            usingHMR &&
            !chain.plugins.has(CHAIN_ID.PLUGIN.REACT_FAST_REFRESH)
          ) {
            chain
              .plugin(CHAIN_ID.PLUGIN.REACT_FAST_REFRESH)
              .use(ReactRefreshRspackPlugin, [
                {
                  test: jsRule.get('test'),
                  include: jsRule.include.values(),
                  exclude: jsRule.exclude.values(),
                  resourceQuery: { not: /^\?raw$/ },
                },
              ])
          }
        }

        const existingIgnoreWarnings = chain.get('ignoreWarnings')
        chain.ignoreWarnings([
          ...(Array.isArray(existingIgnoreWarnings)
            ? existingIgnoreWarnings
            : []),
          isNextCompiledDirnameWarning,
        ])
      },
      rspack: (rspackConfig) => {
        rspackConfig.resolve ??= {}
        rspackConfig.module ??= {}
        rspackConfig.module.rules ??= []
        rspackConfig.plugins ??= []

        rspackConfig.resolve.fallback = {
          ...NODE_BUILTINS_FALLBACK,
          ...rspackConfig.resolve.fallback,
        }

        const existingRoots = rspackConfig.resolve.roots ?? []
        if (!existingRoots.includes(buildData.projectDir)) {
          rspackConfig.resolve.roots = [...existingRoots, buildData.projectDir]
        }

        rspackConfig.module.rules.unshift(nextFontRule)
        if (nextBarrelRule) {
          rspackConfig.module.rules.unshift(nextBarrelRule)
        }

        rspackConfig.module.rules.push(
          {
            test: STATIC_IMAGE_RE,
            issuer: { not: CSS_ISSUER_RE },
            use: [
              {
                loader: NEXT_IMAGE_LOADER_STUB,
                options: {
                  filename: STATIC_IMAGE_FILENAME,
                  disableStaticImages: buildData.imagesDisableStaticImports,
                  projectDir: buildData.projectDir,
                },
              },
            ],
          },
          {
            test: STATIC_IMAGE_RE,
            issuer: CSS_ISSUER_RE,
            type: 'asset/resource',
            generator: { filename: STATIC_IMAGE_FILENAME },
          },
        )

        rspackConfig.plugins.push(
          new StripNodeProtocolPlugin(),
          new StylePreflightPlugin(),
        )

        return rspackConfig
      },
    },
  })
}
