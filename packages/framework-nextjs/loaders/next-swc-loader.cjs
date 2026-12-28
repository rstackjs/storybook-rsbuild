// Adapted from @storybook/nextjs/src/swc/next-swc-loader-patch.ts
/**
 * Standalone Rspack loader that reuses Next.js's own SWC options builder
 * (`next/dist/build/swc/options`) and native SWC bindings (`next/dist/build/swc`),
 * with zero `next/dist/build/webpack/*` or `next/dist/build/webpack-config`
 * coupling and without `next-swc-loader`'s disk-reading `pitch` hook (which
 * fails on Storybook's in-memory virtual entries).
 */
const { createRequire } = require('node:module')
const path = require('node:path')

const swcEnvCache = new Map()

function createProjectRequire(projectDir) {
  if (projectDir) {
    try {
      return createRequire(path.join(projectDir, 'package.json'))
    } catch {
      // Fall through to local require
    }
  }
  return require
}

function loadNextSwcEnv(projectDir) {
  const key = projectDir || ''
  if (swcEnvCache.has(key)) return swcEnvCache.get(key)

  const projectRequire = createProjectRequire(projectDir)
  const loadFromProjectOrLocal = (specifier) => {
    try {
      return projectRequire(specifier)
    } catch {
      return require(specifier)
    }
  }

  const swc = loadFromProjectOrLocal('next/dist/build/swc')
  const { getLoaderSWCOptions } = loadFromProjectOrLocal(
    'next/dist/build/swc/options',
  )

  const env = {
    swc,
    getLoaderSWCOptions,
  }
  swcEnvCache.set(key, env)
  return env
}

async function loaderTransform(source, inputSourceMap) {
  const filename = this.resourcePath || ''
  if (filename.endsWith('.d.ts')) {
    return [source, inputSourceMap]
  }

  const loaderOptions =
    typeof this.getOptions === 'function' ? this.getOptions() || {} : {}
  const rootDir = loaderOptions.rootDir || this.rootContext || process.cwd()
  const nextConfig = loaderOptions.nextConfig || {}

  // Respect Storybook's `features.developmentModeForBuild` independently from
  // `hasReactRefresh` (which stays gated on HMR in dev mode).
  const development =
    this.mode === 'development' ||
    Boolean(loaderOptions.developmentModeForBuild) ||
    Boolean(nextConfig.experimental?.allowDevelopmentBuild)

  const env = loadNextSwcEnv(rootDir)
  if (typeof env.swc.loadBindings === 'function') {
    await env.swc.loadBindings(Boolean(nextConfig.experimental?.useWasmBinary))
  }

  const pagesDir = loaderOptions.pagesDir
  const isPageFile = pagesDir ? filename.startsWith(pagesDir) : false
  const relativeFilePathFromRoot = rootDir
    ? path.relative(rootDir, filename)
    : filename

  const swcOptions = env.getLoaderSWCOptions({
    filename,
    development,
    isServer: false,
    pagesDir,
    appDir: loaderOptions.appDir,
    isPageFile,
    hasReactRefresh: Boolean(loaderOptions.hasReactRefresh),
    configDir: rootDir,
    modularizeImports: nextConfig.modularizeImports,
    // Intentionally omit `optimizePackageImports`: without Next.js's webpack
    // `next-barrel-loader`, emitting `__barrel_optimize__` matchResources is
    // incomplete. Barrel imports rely on standard Rspack tree-shaking instead.
    optimizePackageImports: undefined,
    optimizeServerReact: false,
    swcPlugins: nextConfig.experimental?.swcPlugins,
    swcEnvOptions: nextConfig.experimental?.swcEnvOptions,
    compilerOptions: nextConfig.compiler,
    jsConfig: loaderOptions.jsConfig,
    supportedBrowsers: loaderOptions.supportedBrowsers,
    swcCacheDir: loaderOptions.swcCacheDir,
    relativeFilePathFromRoot,
    // Disable SWC's static RSC import-boundary check (matching Next.js's own
    // `getJestSWCOptions`): SWC runs before Rspack `resolve.alias`, so client
    // stories importing Storybook-mocked `next/headers` / `next/cache` must
    // not be rejected at parse time.
    serverComponents: false,
    esm: Boolean(loaderOptions.esm),
  })

  // Next.js's `isTypeScriptFile` only checks `.ts`/`.tsx`; ensure `.mts`/`.cts`
  // files also parse as TypeScript without JSX.
  if (/\.[cm]ts$/i.test(filename) && swcOptions.jsc?.parser) {
    swcOptions.jsc.parser.syntax = 'typescript'
    swcOptions.jsc.parser.tsx = false
    delete swcOptions.jsc.parser.jsx
  }

  // Let Rspack's DefinePlugin (owned by builder-rsbuild + framework-react's
  // `developmentModeForBuild`) be the single source of truth for
  // `process.env.NODE_ENV` instead of baking it in during SWC transform.
  if (swcOptions.jsc?.transform?.optimizer?.globals?.envs) {
    delete swcOptions.jsc.transform.optimizer.globals.envs.NODE_ENV
  }

  // Preserve `builder-rsbuild` / `@storybook/nextjs`'s `env.bugfixes` semantics
  // so Safari parameter-destructuring lowering does not break play-function
  // mount context detection.
  if (!loaderOptions.babelRemoveBugfixes && swcOptions.env) {
    swcOptions.env.bugfixes ??= true
  }

  const programmaticOptions = {
    ...swcOptions,
    filename,
    sourceMaps: Boolean(this.sourceMap),
    inlineSourcesContent: Boolean(this.sourceMap),
    sourceFileName: filename,
  }

  if (inputSourceMap) {
    programmaticOptions.inputSourceMap =
      typeof inputSourceMap === 'string'
        ? inputSourceMap
        : JSON.stringify(inputSourceMap)
  }

  const output = await env.swc.transform(source, programmaticOptions)
  return [output.code, output.map ? JSON.parse(output.map) : undefined]
}

function nextSwcLoader(inputSource, inputSourceMap) {
  const callback = this.async()
  loaderTransform.call(this, inputSource, inputSourceMap).then(
    ([transformedSource, outputSourceMap]) => {
      callback(null, transformedSource, outputSourceMap || inputSourceMap)
    },
    (err) => {
      callback(err)
    },
  )
}

// Pass Buffers directly to Rust NAPI bindings; leave `pitch` undefined so
// Storybook's in-memory virtual entries compile cleanly.
nextSwcLoader.raw = true

module.exports = nextSwcLoader
