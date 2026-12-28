import { existsSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { isAbsolute, join, resolve as resolvePath } from 'node:path'
import { logger } from 'storybook/internal/node-logger'

const CUSTOMIZING_DOCS_URL =
  'https://storybook.rsbuild.rs/guide/framework/nextjs#customizing-rsbuild--rspack'
const SASS_DOCS_URL =
  'https://storybook.rsbuild.rs/guide/framework/nextjs#sass--less'

/**
 * Pure-data Next.js 16 build configuration assembled directly from Next.js's
 * standalone helpers (`loadConfig`, `loadJsConfig`, `getSupportedBrowsers`,
 * `getDefineEnv`) — with zero `getBaseWebpackConfig()` or
 * `next/dist/build/webpack/*` coupling.
 */
export interface NextBuildData {
  projectDir: string
  configFile?: string
  /** Next.js client module aliases (`@opentelemetry/api`, `app-router-context`) */
  alias: Record<string, string | string[] | false>
  /** Resolved `nextConfig.images.loaderFile` path, if configured */
  imagesLoaderFile?: string
  /** Whether Node.js browser polyfills are enabled (`experimental.fallbackNodePolyfills !== false`) */
  fallbackNodePolyfills: boolean
  /** Client DefinePlugin definitions from `getDefineEnv()` */
  defines: Record<string, string>
  /** Resolved `tsconfig.json` or `jsconfig.json` path, if present */
  jsConfigPath?: string
  /** Options passed to our standalone `loaders/next-swc-loader.cjs` */
  clientSwcOptions: Record<string, any>
  /** User-declared `nextConfig.transpilePackages` */
  transpilePackages: string[]
  /** `nextConfig.images.disableStaticImages` (default false) */
  imagesDisableStaticImports: boolean
}

export interface NextConfigCaveats {
  warnings: string[]
  infos: string[]
}

export interface LoadNextBuildDataOptions {
  dev?: boolean
  /**
   * Explicit Next.js config file path passed via `framework.options.nextConfigPath`.
   * When set, `loadNextBuildData` verifies Next.js actually loaded this exact file.
   */
  expectedConfigFile?: string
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

function tryResolve(
  projectRequire: NodeRequire,
  specifier: string,
): string | undefined {
  try {
    return projectRequire.resolve(specifier)
  } catch {
    return undefined
  }
}

function canonicalPath(filePath: string): string {
  try {
    return realpathSync(filePath)
  } catch {
    return resolvePath(filePath)
  }
}

function findNextDir(dir: string, name: 'pages' | 'app'): string | undefined {
  const rootCandidate = join(dir, name)
  if (existsSync(rootCandidate)) return rootCandidate
  const srcCandidate = join(dir, 'src', name)
  if (existsSync(srcCandidate)) return srcCandidate
  return undefined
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

function loadGetSupportedBrowsers(
  projectRequire: NodeRequire,
): (dir: string, dev: boolean) => string[] | undefined {
  try {
    const mod = projectRequire('next/dist/build/get-supported-browsers')
    if (typeof mod.getSupportedBrowsers === 'function') {
      return mod.getSupportedBrowsers
    }
  } catch {
    // Fall back to Next.js 16.0–16.1 internal location (matches @storybook/nextjs).
  }
  const utilsMod = projectRequire('next/dist/build/utils')
  return utilsMod.getSupportedBrowsers
}

function buildClientAliases(
  projectRequire: NodeRequire,
): Record<string, string | string[] | false> {
  const alias: Record<string, string | string[] | false> = {}

  const otelApi = tryResolve(
    projectRequire,
    'next/dist/compiled/@opentelemetry/api',
  )
  if (otelApi) {
    alias['@opentelemetry/api'] = otelApi
  }

  const appRouterCtx = tryResolve(
    projectRequire,
    'next/dist/shared/lib/app-router-context.shared-runtime',
  )
  if (appRouterCtx) {
    alias['next/dist/shared/lib/app-router-context'] = appRouterCtx
  }

  return alias
}

let activeWorkerGuardCount = 0
let savedWorkerGuardValue: string | undefined

/**
 * Syncs `@next/env`'s cached `initialEnv` snapshot after restoring
 * `process.env.__NEXT_PRIVATE_RENDER_WORKER` so calling `@next/env.resetEnv()`
 * later never resurrects `'defined'`.
 */
function syncNextEnvWorkerGuard(
  projectRequire: NodeRequire,
  valueToRestore: string | undefined,
): void {
  try {
    const nextPkgPath = projectRequire.resolve('next/package.json')
    const nextEnv = createRequire(nextPkgPath)('@next/env') as {
      updateInitialEnv?: (env: Record<string, string | undefined>) => void
    }
    nextEnv.updateInitialEnv?.({
      __NEXT_PRIVATE_RENDER_WORKER: valueToRestore,
    })
  } catch {
    // Ignore if `@next/env` is unavailable or does not expose `updateInitialEnv`.
  }
}

async function loadNextConfigWithWorkerGuard(
  projectDir: string,
  projectRequire: NodeRequire,
  phase: string,
): Promise<any> {
  const configMod = projectRequire('next/dist/server/config')
  const loadConfig =
    configMod.default?.default || configMod.default || configMod

  // Reference-count concurrent loads so overlapping `rsbuildFinal` calls never
  // capture `'defined'` as the saved value and leak it after completion.
  if (activeWorkerGuardCount === 0) {
    savedWorkerGuardValue = process.env.__NEXT_PRIVATE_RENDER_WORKER
  }
  activeWorkerGuardCount++

  // Match upstream `@storybook/nextjs` (`utils.ts`): prevent `loadConfig()`
  // from installing Next.js's global `webpack` require-hook remap.
  process.env.__NEXT_PRIVATE_RENDER_WORKER = 'defined'

  try {
    return await loadConfig(phase, projectDir)
  } finally {
    activeWorkerGuardCount--
    if (activeWorkerGuardCount === 0) {
      const valueToRestore = savedWorkerGuardValue
      savedWorkerGuardValue = undefined
      if (valueToRestore === undefined) {
        delete process.env.__NEXT_PRIVATE_RENDER_WORKER
      } else {
        process.env.__NEXT_PRIVATE_RENDER_WORKER = valueToRestore
      }
      syncNextEnvWorkerGuard(projectRequire, valueToRestore)
    }
  }
}

/**
 * Load `next.config.*` and assemble all pure-data Next.js 16 build inputs
 * (defines, aliases, Node polyfill toggle, tsconfig/jsconfig path, and
 * standalone SWC loader options) directly from Next.js's standalone helpers.
 *
 * Fails fast in both dev and production if `next` (v16) is missing, an
 * explicit `expectedConfigFile` did not match what Next.js loaded, or config
 * loading throws.
 */
export async function loadNextBuildData(
  dir?: string,
  { dev = true, expectedConfigFile }: LoadNextBuildDataOptions = {},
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
    const nextConfig = await loadNextConfigWithWorkerGuard(
      projectDir,
      projectRequire,
      phase,
    )

    if (expectedConfigFile) {
      const expectedCanonical = canonicalPath(expectedConfigFile)
      const actualConfigFile = nextConfig.configFile
        ? canonicalPath(nextConfig.configFile)
        : undefined
      if (!actualConfigFile || actualConfigFile !== expectedCanonical) {
        const loadedDesc = nextConfig.configFile
          ? `loaded "${nextConfig.configFile}" instead`
          : 'no config file was loaded'
        throw new Error(
          `Configured \`framework.options.nextConfigPath\` points to "${expectedConfigFile}", ` +
            `but Next.js ${loadedDesc}. Next.js only loads standard config filenames ` +
            '(next.config.ts, next.config.mts, next.config.mjs, next.config.js) in the target directory.',
        )
      }
    }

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

    const pagesDir = findNextDir(projectDir, 'pages')
    const appDir = findNextDir(projectDir, 'app')

    const distDir = join(projectDir, nextConfig.distDir || '.next')

    // Explicit exemption documented in packages/framework-nextjs/AGENTS.md
    // (precedent: vite-plugin-storybook-nextjs).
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

    const clientSwcOptions: Record<string, any> = {
      rootDir: projectDir,
      pagesDir,
      appDir,
      hasReactRefresh: dev,
      nextConfig: configWithoutWebpack,
      jsConfig,
      supportedBrowsers,
      swcCacheDir: join(distDir, 'cache', 'swc'),
      esm: false,
    }

    const alias = buildClientAliases(projectRequire)
    const imagesLoaderFile = nextConfig.images?.loaderFile
      ? isAbsolute(nextConfig.images.loaderFile)
        ? nextConfig.images.loaderFile
        : resolvePath(projectDir, nextConfig.images.loaderFile)
      : undefined
    const fallbackNodePolyfills =
      nextConfig.experimental?.fallbackNodePolyfills !== false

    if (!nextConfig.configFile) {
      logger.warn(
        'No next.config file was found, so Next.js defaults are in effect. If a ' +
          'config was expected, set `framework.options.nextConfigPath` in ' +
          '.storybook/main.ts (relative to the project root).',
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
      imagesLoaderFile,
      fallbackNodePolyfills,
      defines,
      jsConfigPath,
      clientSwcOptions,
      transpilePackages: userTranspilePackages,
      imagesDisableStaticImports:
        nextConfig.images?.disableStaticImages ?? false,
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
