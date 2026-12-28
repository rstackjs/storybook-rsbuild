import { mergeRsbuildConfig } from '@rsbuild/core'
import {
  PLUGIN_NODE_POLYFILL_NAME,
  pluginNodePolyfill,
} from '@rsbuild/plugin-node-polyfill'
import { ReactRefreshRspackPlugin } from '@rspack/plugin-react-refresh'
import { createRequire } from 'node:module'
import { dirname, join, resolve as resolvePath } from 'node:path'
import { fileURLToPath } from 'node:url'
import { rsbuildFinal as reactRsbuildFinal } from 'storybook-react-rsbuild/preset'
import { logger } from 'storybook/internal/node-logger'
import type { PresetProperty } from 'storybook/internal/types'
import type { FrameworkOptions, StorybookConfig } from './types'
import { loadNextBuildData } from './utils/next-config'
import { checkPostcssConfig } from './utils/postcss-preflight'
import {
  buildTranspilePackagePattern,
  hasCustomToolsSwc,
  isNextCompiledDirnameWarning,
  makeFontRule,
  NODE_BUILTINS_FALLBACK,
  resolveNextConfigTarget,
  resolveNodeProtocolRequest,
  rulesHandleLess,
  rulesHandleSass,
  TARGET_CSS_RE,
  withRuntimeUrlFilter,
} from './utils/preset-helpers'

const resolve = (id: string) => fileURLToPath(import.meta.resolve(id))

// Works both from compiled `dist/preset.js` and source `src/preset.ts`.
const PACKAGE_ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), '..')
const loaderPath = (file: string) => join(PACKAGE_ROOT, 'loaders', file)

const BUILDER_PATH = resolve('storybook-builder-rsbuild')
const RENDERER_PATH = resolve('@storybook/react/preset')
const PREVIEW_PATH = resolve('storybook-nextjs-rsbuild/preview')
const HEADERS_MOCK = resolve('storybook-nextjs-rsbuild/headers.mock')
const NAVIGATION_MOCK = resolve('storybook-nextjs-rsbuild/navigation.mock')
const ROUTER_MOCK = resolve('storybook-nextjs-rsbuild/router.mock')
const CACHE_MOCK = resolve('storybook-nextjs-rsbuild/cache.mock')
const LINK_MOCK = resolve('storybook-nextjs-rsbuild/link.mock')
const STYLED_JSX_DIR = dirname(resolve('styled-jsx/package.json'))

const NEXT_IMAGE_MOCK = loaderPath('next-image-mock.js')
const NEXT_LEGACY_IMAGE_MOCK = loaderPath('next-legacy-image-mock.js')
const NEXT_IMAGE_LOADER_STUB = loaderPath('next-image-loader-stub.cjs')
const NEXT_SWC_LOADER = loaderPath('next-swc-loader.cjs')
const FONT_LOADER = loaderPath('storybook-nextjs-font-loader.cjs')
const EMPTY_MODULE = loaderPath('empty-module.cjs')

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
const STATIC_IMAGE_FILENAME = 'static/media/[name].[contenthash:8][ext]'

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
  const cwd = process.cwd()
  const { projectDir, expectedConfigFile } = resolveNextConfigTarget(
    frameworkOptions?.nextConfigPath,
    cwd,
  )

  const isDev = options.configType !== 'PRODUCTION'
  const developmentModeForBuild = Boolean(
    options.features?.developmentModeForBuild,
  )
  const babelRemoveBugfixes = Boolean(
    (options.features as Record<string, unknown> | undefined)
      ?.babelRemoveBugfixes,
  )

  const buildData = await loadNextBuildData(projectDir, {
    dev: isDev,
    expectedConfigFile,
  })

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
    'sb-original/next-image-loader': buildData.imagesLoaderFile ?? EMPTY_MODULE,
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

  const allAliases = {
    ...buildData.alias,
    ...storybookOverrideAliases,
  }

  logger.info('Using Next.js SWC loader for JS/TS compilation')

  const nextFontRule = makeFontRule(FONT_LOADER, buildData.projectDir)

  // Rsbuild (and reactRsbuildFinal's developmentModeForBuild) owns NODE_ENV.
  const nextDefines: Record<string, string> = { ...buildData.defines }
  delete nextDefines['process.env.NODE_ENV']

  const transpileInclude = buildData.transpilePackages.map(
    buildTranspilePackagePattern,
  )
  const userSetTsconfigPath = Boolean(reactConfig.source?.tsconfigPath)

  // Run read-only PostCSS preflight inside an Rsbuild plugin after final
  // config resolution (`api.context.rootPath`), before `rsbuild:css` calls
  // `postcss-load-config` in `modifyBundlerChain`, so a user `rsbuildFinal`
  // overriding `root` is always respected.
  const postcssPreflightPlugin = {
    name: 'storybook-nextjs:postcss-preflight',
    setup(api: any) {
      let checked = false
      api.modifyRsbuildConfig(async (rsbuildConfig: any) => {
        if (checked) return rsbuildConfig
        checked = true
        await checkPostcssConfig(api.context.rootPath)
        return rsbuildConfig
      })
    },
  }

  const hasNodePolyfillPlugin =
    Array.isArray(reactConfig.plugins) &&
    reactConfig.plugins.some(
      (p) =>
        p &&
        typeof p === 'object' &&
        'name' in p &&
        p.name === PLUGIN_NODE_POLYFILL_NAME,
    )
  const extraPlugins = [
    postcssPreflightPlugin,
    ...(buildData.fallbackNodePolyfills && !hasNodePolyfillPlugin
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
      : []),
  ]

  return mergeRsbuildConfig(reactConfig, {
    plugins: extraPlugins,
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

        // Insert Next.js static-image branches inside `CHAIN_ID.RULE.IMAGE`
        // right before the fallback `image-asset` oneOf so Rsbuild's `?url`,
        // `?inline`, `?raw`, and `with { type: 'text' }` queries stay intact.
        if (chain.module.rules.has(CHAIN_ID.RULE.IMAGE)) {
          const imageRule = chain.module.rule(CHAIN_ID.RULE.IMAGE)
          const defaultImageOneOf = `${CHAIN_ID.RULE.IMAGE}-asset`

          const nextStaticImageRule = imageRule
            .oneOf('next-static-image')
            .test(STATIC_IMAGE_RE)
            .issuer({ not: CSS_ISSUER_RE })
            .dependency({ not: ['url'] })
            .type('javascript/auto')
          nextStaticImageRule
            .use('next-image-loader-stub')
            .loader(NEXT_IMAGE_LOADER_STUB)
            .options({
              filename: STATIC_IMAGE_FILENAME,
              disableStaticImages: buildData.imagesDisableStaticImports,
            })

          const nextStaticImageUrlRule = imageRule
            .oneOf('next-static-image-url')
            .test(STATIC_IMAGE_RE)
            .dependency('url')
            .type('asset/resource')
            .set('generator', { filename: STATIC_IMAGE_FILENAME })

          const nextStaticImageCssRule = imageRule
            .oneOf('next-static-image-css')
            .test(STATIC_IMAGE_RE)
            .issuer(CSS_ISSUER_RE)
            .type('asset/resource')
            .set('generator', { filename: STATIC_IMAGE_FILENAME })

          if (imageRule.oneOfs.has(defaultImageOneOf)) {
            nextStaticImageRule.before(defaultImageOneOf)
            nextStaticImageUrlRule.before(defaultImageOneOf)
            nextStaticImageCssRule.before(defaultImageOneOf)
          }
        }

        if (!chain.module.rules.has(CHAIN_ID.RULE.JS)) {
          throw new Error(
            'storybook-nextjs-rsbuild could not find Rsbuild JS rule (`CHAIN_ID.RULE.JS`). ' +
              'Ensure `@rsbuild/core` >= 2.0.0 is installed.',
          )
        }
        const jsRule = chain.module.rule(CHAIN_ID.RULE.JS)
        if (!jsRule.oneOfs.has(CHAIN_ID.ONE_OF.JS_MAIN)) {
          throw new Error(
            'storybook-nextjs-rsbuild could not find Rsbuild v2 `CHAIN_ID.ONE_OF.JS_MAIN` rule. ' +
              'Ensure `@rsbuild/core` >= 2.0.0 is installed.',
          )
        }
        const targetJsRule = jsRule.oneOf(CHAIN_ID.ONE_OF.JS_MAIN)

        if (hasCustomToolsSwc(environment.config.tools?.swc)) {
          logger.warn(
            'Detected custom `tools.swc` configuration. storybook-nextjs-rsbuild ' +
              'replaces Rsbuild’s `builtin:swc-loader` with Next.js’s SWC loader ' +
              '(`next/dist/build/swc`), so Rsbuild `tools.swc` options are not ' +
              'applied. Configure SWC transforms (`compiler.*`, `modularizeImports`, ' +
              'or `experimental.swcPlugins`) in `next.config.*` or `tsconfig.json` instead.',
          )
        }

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
            developmentModeForBuild,
            babelRemoveBugfixes,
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

        rspackConfig.plugins.push(
          new StripNodeProtocolPlugin(),
          new StylePreflightPlugin(),
        )

        return rspackConfig
      },
    },
  })
}
