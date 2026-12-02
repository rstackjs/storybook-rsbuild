import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, resolve as resolvePath } from 'node:path'
import { logger } from 'storybook/internal/node-logger'

const CUSTOMIZING_DOCS_URL =
  'https://storybook.rsbuild.rs/guide/framework/nextjs#customizing-rsbuild--rspack'
const SASS_DOCS_URL =
  'https://storybook.rsbuild.rs/guide/framework/nextjs#sass--less'

/**
 * Pure-data Next.js 16 build configuration assembled directly from Next.js's
 * standalone helpers (`loadConfig`, `loadJsConfig`, `getSupportedBrowsers`,
 * `findDir`, `getDefineEnv`) — with zero `getBaseWebpackConfig()` or
 * `next-rspack` coupling.
 */
export interface NextBuildData {
  projectDir: string
  configFile?: string
  /** Upstream-aligned Next.js client module aliases */
  alias: Record<string, string | string[] | false>
  /** 22-entry Node browser polyfill fallback map (or all `false` if disabled) */
  fallback: Record<string, string | string[] | false>
  /** Client DefinePlugin definitions from `getDefineEnv()` */
  defines: Record<string, string>
  /** Resolved `tsconfig.json` or `jsconfig.json` path, if present */
  jsConfigPath?: string
  /** Client `next-swc-loader` options */
  clientSwcOptions: Record<string, any>
  /** User-declared `nextConfig.transpilePackages` */
  transpilePackages: string[]
  /** `nextConfig.images.disableStaticImages` (default false) */
  imagesDisableStaticImports: boolean
  /** Absolute path to Next.js's vendored `buffer` polyfill module */
  bufferModulePath: string
}

export interface NextConfigCaveats {
  warnings: string[]
  infos: string[]
}

/**
 * The Next.js config-loading phase matching the Storybook build mode:
 * dev → PHASE_DEVELOPMENT_SERVER, prod → PHASE_PRODUCTION_BUILD.
 */
export function configLoadPhase(
  dev: boolean,
  phases: {
    PHASE_DEVELOPMENT_SERVER: string
    PHASE_PRODUCTION_BUILD: string
  },
): string {
  return dev ? phases.PHASE_DEVELOPMENT_SERVER : phases.PHASE_PRODUCTION_BUILD
}

/**
 * `[major, minor]` of the `next` package resolved from `projectDir`, or `null`
 * if unresolvable.
 */
export function getNextVersion(
  projectDir: string = process.cwd(),
): [number, number] | null {
  try {
    const projectRequire = createRequire(
      join(resolvePath(projectDir), 'package.json'),
    )
    const { version } = projectRequire('next/package.json') as {
      version: string
    }
    const [maj, min] = version.split('.').map((n: string) => parseInt(n, 10))
    return Number.isNaN(maj) || Number.isNaN(min) ? null : [maj, min]
  } catch {
    return null
  }
}

/**
 * Inspect the user's `next.config.*` and surface clear guidance for bundler
 * fields that are intentionally not bridged into Rsbuild.
 */
export function detectNextConfigCaveats(nextConfig: any): NextConfigCaveats {
  const warnings: string[] = []
  const infos: string[] = []

  if (!nextConfig || typeof nextConfig !== 'object') {
    return { warnings, infos }
  }

  if (typeof nextConfig.webpack === 'function') {
    warnings.push(
      'Detected a custom `webpack()` function in your next.config. ' +
        'storybook-nextjs-rsbuild does not execute `next.config.webpack()` — ' +
        'move Storybook-specific bundler customizations (such as SVGR, aliases, ' +
        'defines, or fallbacks) to `rsbuildFinal` in .storybook/main.ts. ' +
        `See ${CUSTOMIZING_DOCS_URL}`,
    )
  }

  const TURBO_KEYS = ['rules', 'resolveAlias', 'resolveExtensions'] as const
  const hasEntries = (v: unknown): boolean => {
    if (Array.isArray(v)) return v.length > 0
    if (v && typeof v === 'object') return Object.keys(v).length > 0
    return false
  }
  const collectTurbo = (cfg: any, location: string): string[] =>
    cfg && typeof cfg === 'object'
      ? TURBO_KEYS.filter((k) => hasEntries(cfg[k])).map(
          (k) => `${location}.${k}`,
        )
      : []

  const turboKeys = [
    ...collectTurbo(nextConfig.turbopack, 'turbopack'),
    ...collectTurbo(nextConfig.experimental?.turbo, 'experimental.turbo'),
  ]
  if (turboKeys.length > 0) {
    warnings.push(
      `Detected Turbopack config (${turboKeys.join(', ')}) in your next.config. ` +
        'Turbopack settings are not applied in Rspack-based Storybook — ' +
        'configure equivalents (such as `@rsbuild/plugin-svgr` or `resolve.alias`) ' +
        `via \`rsbuildFinal\` in .storybook/main.ts. See ${CUSTOMIZING_DOCS_URL}`,
    )
  }

  if (
    nextConfig.sassOptions &&
    typeof nextConfig.sassOptions === 'object' &&
    Object.keys(nextConfig.sassOptions).length > 0
  ) {
    infos.push(
      'Detected `sassOptions` in your next.config. storybook-nextjs-rsbuild ' +
        'delegates CSS/Sass to Rsbuild, so Sass is opt-in via `@rsbuild/plugin-sass` ' +
        '(`pluginSass({ sassLoaderOptions })`) in `rsbuildFinal`. ' +
        `See ${SASS_DOCS_URL}`,
    )
  }

  return { warnings, infos }
}

const WEBPACK_ONLY_CONFIG_ERROR_RE =
  /not supported when using Turbopack|only supported with webpack/i

export function isWebpackOnlyConfigError(err: unknown): boolean {
  return err instanceof Error && WEBPACK_ONLY_CONFIG_ERROR_RE.test(err.message)
}

/**
 * 22-entry Node browser polyfill fallback map matching
 * `next/dist/build/webpack-config.js` (client compiler). All entries resolve
 * from Next.js's own vendored `next/dist/compiled/*` + `polyfills/process`,
 * requiring zero extra npm dependencies.
 */
const NODE_POLYFILL_FALLBACK_TARGETS: Record<string, string> = {
  assert: 'next/dist/compiled/assert',
  buffer: 'next/dist/compiled/buffer',
  constants: 'next/dist/compiled/constants-browserify',
  crypto: 'next/dist/compiled/crypto-browserify',
  domain: 'next/dist/compiled/domain-browser',
  http: 'next/dist/compiled/stream-http',
  https: 'next/dist/compiled/https-browserify',
  os: 'next/dist/compiled/os-browserify',
  path: 'next/dist/compiled/path-browserify',
  punycode: 'next/dist/compiled/punycode',
  process: 'next/dist/build/polyfills/process',
  querystring: 'next/dist/compiled/querystring-es3',
  stream: 'next/dist/compiled/stream-browserify',
  string_decoder: 'next/dist/compiled/string_decoder',
  sys: 'next/dist/compiled/util',
  timers: 'next/dist/compiled/timers-browserify',
  tty: 'next/dist/compiled/tty-browserify',
  util: 'next/dist/compiled/util',
  vm: 'next/dist/compiled/vm-browserify',
  zlib: 'next/dist/compiled/browserify-zlib',
  events: 'next/dist/compiled/events',
  setImmediate: 'next/dist/compiled/setimmediate',
}

export function buildNodePolyfillFallback(
  projectRequire: NodeRequire,
  disablePolyfills: boolean,
): Record<string, string | false> {
  const fallback: Record<string, string | false> = {}
  for (const [key, target] of Object.entries(NODE_POLYFILL_FALLBACK_TARGETS)) {
    fallback[key] = disablePolyfills ? false : projectRequire.resolve(target)
  }
  return fallback
}

function assertNextInstalled(
  projectDir: string,
  projectRequire: NodeRequire,
): { version: string; major: number; minor: number } {
  let version: string
  try {
    const pkg = projectRequire('next/package.json') as { version?: string }
    version = pkg.version ?? ''
  } catch (err) {
    throw new Error(
      `storybook-nextjs-rsbuild could not resolve "next" from ${projectDir}. ` +
        'Install Next.js 16 (>=16.0.0 <17.0.0) in your project.',
      { cause: err },
    )
  }

  const [major, minor] = version.split('.').map((n) => parseInt(n, 10))
  if (major !== 16 || Number.isNaN(minor)) {
    throw new Error(
      `storybook-nextjs-rsbuild requires Next.js 16 (>=16.0.0 <17.0.0), ` +
        `but found next@${version || 'unknown'} in ${projectDir}.`,
    )
  }

  return { version, major, minor }
}

function restoreEnvVar(
  key:
    | 'TURBOPACK'
    | 'NEXT_RSPACK'
    | 'RSPACK_CONFIG_VALIDATE'
    | '__NEXT_PRIVATE_RENDER_WORKER',
  value: string | undefined,
): void {
  if (value === undefined) {
    delete process.env[key]
  } else {
    process.env[key] = value
  }
}

function loadGetSupportedBrowsers(
  projectRequire: NodeRequire,
): (dir: string, dev: boolean) => string[] | undefined {
  try {
    const mod = projectRequire('next/dist/build/get-supported-browsers')
    if (typeof mod.getSupportedBrowsers === 'function') {
      return mod.getSupportedBrowsers
    }
  } catch {
    // Fall back to older Next.js internal location.
  }
  const utilsMod = projectRequire('next/dist/build/utils')
  return utilsMod.getSupportedBrowsers
}

function buildClientAliases(
  projectDir: string,
  projectRequire: NodeRequire,
  nextConfig: any,
): Record<string, string | string[] | false> {
  const alias: Record<string, string | string[] | false> = {
    '@opentelemetry/api': projectRequire.resolve(
      'next/dist/compiled/@opentelemetry/api',
    ),
    'next/dist/shared/lib/app-router-context': projectRequire.resolve(
      'next/dist/shared/lib/app-router-context.shared-runtime',
    ),
    url: projectRequire.resolve('next/dist/compiled/native-url/index.js'),
    setimmediate: projectRequire.resolve('next/dist/compiled/setimmediate'),
  }

  if (nextConfig.images?.loaderFile) {
    const resolvedLoaderFile = isAbsolute(nextConfig.images.loaderFile)
      ? nextConfig.images.loaderFile
      : resolvePath(projectDir, nextConfig.images.loaderFile)
    alias['next/dist/shared/lib/image-loader'] = resolvedLoaderFile
    alias['next/dist/shared/lib/image-loader.js'] = resolvedLoaderFile
  }

  // Next.js 16 browser-variant aliases: swap client modules that have a
  // `.browser` sibling so server-only code stays out of browser chunks.
  try {
    const nextDistDir = join(
      dirname(projectRequire.resolve('next/package.json')),
      'dist',
    )
    const browserVariantsMod = projectRequire(
      'next/dist/build/browser-variant-modules',
    )
    const browserVariantModules: unknown =
      browserVariantsMod.browserVariantModules
    if (Array.isArray(browserVariantModules)) {
      for (const moduleId of browserVariantModules) {
        if (typeof moduleId !== 'string') continue
        try {
          alias[`${join(nextDistDir, `${moduleId}.js`)}$`] =
            projectRequire.resolve(`next/dist/${moduleId}.browser`)
        } catch {
          // Skip if a sibling variant file is absent in a Next.js patch.
        }
      }
    }
  } catch {
    // Optional Next.js 16 internal list.
  }

  return alias
}

function loadDefaultTranspiledPackages(projectRequire: NodeRequire): string[] {
  try {
    const loaded = projectRequire(
      'next/dist/lib/default-transpiled-packages.json',
    )
    if (Array.isArray(loaded)) {
      return loaded.filter((pkg): pkg is string => typeof pkg === 'string')
    }
  } catch {
    // Fall back to Next.js's built-in default when the JSON path changes.
  }
  return ['geist']
}

async function loadNextConfigWithGuards(
  projectDir: string,
  projectRequire: NodeRequire,
  phase: string,
): Promise<any> {
  const configMod = projectRequire('next/dist/server/config')
  const loadConfig =
    configMod.default?.default || configMod.default || configMod

  const savedEnv = {
    TURBOPACK: process.env.TURBOPACK,
    NEXT_RSPACK: process.env.NEXT_RSPACK,
    RSPACK_CONFIG_VALIDATE: process.env.RSPACK_CONFIG_VALIDATE,
    __NEXT_PRIVATE_RENDER_WORKER: process.env.__NEXT_PRIVATE_RENDER_WORKER,
  }

  // Match upstream `@storybook/nextjs`: prevent `loadConfig()` from installing
  // Next.js's global `webpack` require-hook remap.
  process.env.__NEXT_PRIVATE_RENDER_WORKER = 'defined'

  // Match Next.js 16's CLI default (`TURBOPACK='auto'`) so configs using
  // `withRspack(nextConfig)` or Turbopack-only experimental flags load cleanly
  // without `process.exit(1)` or throwing. If the config contains a
  // Webpack-only option, retry once without `TURBOPACK`.
  if (process.env.TURBOPACK === undefined && !process.env.NEXT_RSPACK) {
    process.env.TURBOPACK = 'auto'
  }

  try {
    try {
      return await loadConfig(phase, projectDir)
    } catch (err) {
      if (
        process.env.TURBOPACK !== undefined &&
        isWebpackOnlyConfigError(err)
      ) {
        delete process.env.TURBOPACK
        return await loadConfig(phase, projectDir)
      }
      throw err
    }
  } finally {
    restoreEnvVar('TURBOPACK', savedEnv.TURBOPACK)
    restoreEnvVar('NEXT_RSPACK', savedEnv.NEXT_RSPACK)
    restoreEnvVar('RSPACK_CONFIG_VALIDATE', savedEnv.RSPACK_CONFIG_VALIDATE)
    restoreEnvVar(
      '__NEXT_PRIVATE_RENDER_WORKER',
      savedEnv.__NEXT_PRIVATE_RENDER_WORKER,
    )
  }
}

/**
 * Load `next.config.*` and assemble all pure-data Next.js 16 build inputs
 * (defines, aliases, Node polyfill fallbacks, tsconfig/jsconfig path, and
 * `next-swc-loader` options) directly from Next.js's standalone helpers.
 *
 * Fails fast in both dev and production if `next` (v16) is missing or config
 * loading throws.
 */
export async function loadNextBuildData(
  dir?: string,
  { dev = true }: { dev?: boolean } = {},
): Promise<NextBuildData> {
  const projectDir = resolvePath(dir || process.cwd())
  const projectRequire = createRequire(join(projectDir, 'package.json'))
  const { version: nextVersion } = assertNextInstalled(
    projectDir,
    projectRequire,
  )

  try {
    const constantsMod = projectRequire('next/constants')
    const { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } = constantsMod
    const phase = configLoadPhase(dev, {
      PHASE_DEVELOPMENT_SERVER,
      PHASE_PRODUCTION_BUILD,
    })

    // Note: Next.js's `loadConfig()` invokes `@next/env`'s `loadEnvConfig()`
    // with `dev = (phase === PHASE_DEVELOPMENT_SERVER)`.
    const nextConfig = await loadNextConfigWithGuards(
      projectDir,
      projectRequire,
      phase,
    )

    const caveats = detectNextConfigCaveats(nextConfig)
    for (const warning of caveats.warnings) {
      logger.warn(warning)
    }
    for (const info of caveats.infos) {
      logger.info(info)
    }

    const configWithoutWebpack = { ...nextConfig, webpack: undefined }

    const loadJsConfigMod = projectRequire('next/dist/build/load-jsconfig')
    const loadJsConfig =
      loadJsConfigMod.default?.default ||
      loadJsConfigMod.default ||
      loadJsConfigMod
    const { jsConfig, jsConfigPath } = await loadJsConfig(
      projectDir,
      configWithoutWebpack,
    )

    const getSupportedBrowsers = loadGetSupportedBrowsers(projectRequire)
    const supportedBrowsers = getSupportedBrowsers(projectDir, dev)

    let pagesDir: string | undefined
    let appDir: string | undefined
    try {
      const pagesDirMod = projectRequire('next/dist/lib/find-pages-dir')
      if (typeof pagesDirMod.findDir === 'function') {
        pagesDir = pagesDirMod.findDir(projectDir, 'pages') ?? undefined
        appDir = pagesDirMod.findDir(projectDir, 'app') ?? undefined
      }
    } catch {
      // Optional in component libraries without pages/ or app/.
    }

    const distDir = join(projectDir, nextConfig.distDir || '.next')

    const { getDefineEnv } = projectRequire('next/dist/build/define-env')
    const defines: Record<string, string> = getDefineEnv({
      isTurbopack: false,
      config: configWithoutWebpack,
      dev,
      distDir,
      projectPath: projectDir,
      fetchCacheKeyPrefix: nextConfig.experimental?.fetchCacheKeyPrefix,
      hasRewrites: false,
      isClient: true,
      isEdgeServer: false,
      isNodeServer: false,
      middlewareMatchers: undefined,
      omitNonDeterministic: false,
      rewrites: { beforeFiles: [], afterFiles: [], fallback: [] },
    })

    const userTranspilePackages: string[] = Array.isArray(
      nextConfig.transpilePackages,
    )
      ? [...nextConfig.transpilePackages]
      : []
    const defaultTranspiledPackages =
      loadDefaultTranspiledPackages(projectRequire)
    const optimizePackageImports: string[] = Array.isArray(
      nextConfig.experimental?.optimizePackageImports,
    )
      ? nextConfig.experimental.optimizePackageImports
      : []

    // Mirror Next.js's `finalTranspilePackages` so `next-swc-loader`'s
    // `maybeExclude()` transpiles TypeScript barrel packages in `node_modules`.
    const finalTranspilePackages = Array.from(
      new Set([
        ...userTranspilePackages,
        ...defaultTranspiledPackages,
        ...optimizePackageImports,
      ]),
    )

    // Disable SWC's static RSC import-boundary validator (matching Next.js's
    // own `getJestSWCOptions`): SWC runs before Rspack `resolve.alias`, so
    // leaving `serverComponents: true` rejects client stories importing
    // Storybook-mocked `next/headers` / `next/cache`.
    const clientSwcOptions: Record<string, any> = {
      isServer: false,
      compilerType: 'client',
      rootDir: projectDir,
      pagesDir,
      appDir,
      hasReactRefresh: dev,
      nextConfig: configWithoutWebpack,
      jsConfig,
      transpilePackages: finalTranspilePackages,
      supportedBrowsers,
      swcCacheDir: join(distDir, 'cache', 'swc'),
      serverComponents: false,
      esm: false,
    }

    const alias = buildClientAliases(projectDir, projectRequire, nextConfig)
    const fallback = buildNodePolyfillFallback(
      projectRequire,
      nextConfig.experimental?.fallbackNodePolyfills === false,
    )
    const bufferModulePath = projectRequire.resolve('next/dist/compiled/buffer')

    if (!nextConfig.configFile) {
      logger.warn(
        'No next.config file was found, so Next.js defaults are in effect. If a ' +
          'config was expected, set `framework.options.nextConfigPath` in ' +
          '.storybook/main.ts to point at it (its directory is used as the root).',
      )
    }

    const provenance = nextConfig.configFile
      ? ` from ${nextConfig.configFile}`
      : ''
    logger.info(
      `Loaded Next.js config${provenance}: ${Object.keys(alias).length} aliases, ` +
        `${Object.keys(defines).length} defines`,
    )

    return {
      projectDir,
      configFile: nextConfig.configFile,
      alias,
      fallback,
      defines,
      jsConfigPath,
      clientSwcOptions,
      transpilePackages: userTranspilePackages,
      imagesDisableStaticImports:
        nextConfig.images?.disableStaticImages ?? false,
      bufferModulePath,
    }
  } catch (err) {
    logger.error(
      `Failed to load Next.js config (next@${nextVersion}) from ${projectDir}.`,
    )
    logger.error(
      err instanceof Error ? (err.stack ?? err.message) : String(err),
    )
    throw err
  }
}
