/**
 * Standalone Rspack loader that invokes Next.js's native SWC bindings
 * (`next/dist/build/swc`) directly, with zero `next/dist/build/webpack/*`
 * or `next/dist/build/webpack-config` imports.
 *
 * `next/dist/build/swc` is the bundler-agnostic NAPI/WASM bridge shared by
 * Turbopack and `next/jest`. Calling it directly gives Storybook all Next.js
 * SWC transforms (`next/font`, `next/dynamic`, `styled-jsx`,
 * `optimizePackageImports`, `modularizeImports`, `compiler.emotion`,
 * `compiler.styledComponents`, `compiler.relay`, `compiler.removeConsole`,
 * React Fast Refresh) without coupling to Next.js's webpack loader stack and
 * without `next-swc-loader`'s disk-reading `pitch` hook (which fails on
 * Storybook's in-memory virtual entries).
 */
const { createRequire } = require('node:module')
const path = require('node:path')

const ALWAYS_TRANSPILE_RE = [
  /next[\\/]dist[\\/](esm[\\/])?shared[\\/]lib/,
  /next[\\/]dist[\\/](esm[\\/])?client/,
  /next[\\/]dist[\\/](esm[\\/])?pages/,
  /[\\/](strip-ansi|ansi-regex|styled-jsx)[\\/]/,
]

// Matches Next.js's `FORCE_TRANSPILE_CONDITIONS`: `node_modules` files that
// must still run through `next-swc` even when not listed in `transpilePackages`.
const FORCE_TRANSPILE_CONDITIONS =
  /next\/font|next\/dynamic|use server|use client|use cache/

const NEXT_SERVER_CJS_TRANSFORMS = {
  NextRequest: 'next/dist/server/web/spec-extension/request',
  NextResponse: 'next/dist/server/web/spec-extension/response',
  ImageResponse: 'next/dist/server/web/spec-extension/image-response',
  userAgentFromString: 'next/dist/server/web/spec-extension/user-agent',
  userAgent: 'next/dist/server/web/spec-extension/user-agent',
}

const NEXT_DIST_CJS_RE =
  /[\\/]next[\\/]dist[\\/](?:shared[\\/]lib|client|pages)[\\/]/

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
  const resolveOptional = (specifier) => {
    try {
      return projectRequire.resolve(specifier)
    } catch {
      try {
        return require.resolve(specifier)
      } catch {
        return undefined
      }
    }
  }

  const swc = loadFromProjectOrLocal('next/dist/build/swc')
  const regeneratorRuntimePath = resolveOptional(
    'next/dist/compiled/regenerator-runtime',
  )

  const env = {
    swc,
    projectRequire,
    regeneratorRuntimePath,
  }
  swcEnvCache.set(key, env)
  return env
}

function isResourceInPackages(resource, packageNames) {
  if (!Array.isArray(packageNames) || packageNames.length === 0) return false
  const normalized = resource.replaceAll('\\', '/')
  return packageNames.some((pkg) => {
    const normalizedPkg = String(pkg).replaceAll('\\', '/')
    return (
      normalized.includes(`/node_modules/${normalizedPkg}/`) ||
      normalized.startsWith(`node_modules/${normalizedPkg}/`)
    )
  })
}

function maybeExclude(resourcePath, transpilePackages) {
  if (ALWAYS_TRANSPILE_RE.some((re) => re.test(resourcePath))) {
    return false
  }
  if (isResourceInPackages(resourcePath, transpilePackages)) {
    return false
  }
  const normalized = resourcePath.replaceAll('\\', '/')
  return (
    normalized.includes('/node_modules/') ||
    normalized.startsWith('node_modules/')
  )
}

function getParserOptions(filename, jsConfig) {
  const isTSFile = /\.[cm]?ts$/i.test(filename)
  const hasTsSyntax = /\.[cm]?tsx?$/i.test(filename)
  const enableDecorators = Boolean(
    jsConfig?.compilerOptions?.experimentalDecorators,
  )
  return {
    syntax: hasTsSyntax ? 'typescript' : 'ecmascript',
    dynamicImport: true,
    decorators: enableDecorators,
    // Exclude plain `.ts` files from JSX parsing so `<T>` generics and
    // angle-bracket type assertions are never misinterpreted as JSX tags.
    [hasTsSyntax ? 'tsx' : 'jsx']: !isTSFile,
    importAssertions: true,
  }
}

function getStyledComponentsOptions(styledComponentsConfig, development) {
  if (!styledComponentsConfig) return null
  if (typeof styledComponentsConfig === 'object') {
    return {
      ...styledComponentsConfig,
      displayName: styledComponentsConfig.displayName ?? Boolean(development),
    }
  }
  return { displayName: Boolean(development) }
}

function getEmotionOptions(emotionConfig, development) {
  if (!emotionConfig) return null
  let autoLabel = Boolean(development)
  if (typeof emotionConfig === 'object' && emotionConfig.autoLabel) {
    if (emotionConfig.autoLabel === 'never') {
      autoLabel = false
    } else if (emotionConfig.autoLabel === 'always') {
      autoLabel = true
    }
  }
  return {
    enabled: true,
    autoLabel,
    sourcemap: development,
    ...(typeof emotionConfig === 'object'
      ? {
          importMap: emotionConfig.importMap,
          labelFormat: emotionConfig.labelFormat,
          sourcemap: development && emotionConfig.sourceMap,
        }
      : {}),
  }
}

function normalizeModularizeImports(modularizeImports) {
  if (!modularizeImports) return undefined
  return Object.fromEntries(
    Object.entries(modularizeImports).map(([mod, config]) => [
      mod,
      {
        ...config,
        transform:
          typeof config.transform === 'string'
            ? config.transform
            : Object.entries(config.transform),
      },
    ]),
  )
}

function resolveSwcPlugins(swcPlugins, rootDir, projectRequire) {
  if (!Array.isArray(swcPlugins) || swcPlugins.length === 0) return []
  return swcPlugins.filter(Array.isArray).map(([name, opts]) => {
    let resolved
    try {
      resolved = projectRequire.resolve(
        name,
        rootDir ? { paths: [rootDir] } : undefined,
      )
    } catch {
      resolved = require.resolve(
        name,
        rootDir ? { paths: [rootDir] } : undefined,
      )
    }
    return [resolved, opts]
  })
}

function buildClientSwcOptions({
  filename,
  rootDir,
  pagesDir,
  appDir,
  development,
  hasReactRefresh,
  nextConfig = {},
  jsConfig,
  supportedBrowsers,
  swcCacheDir,
  esm = false,
  sourceMap = false,
  inputSourceMap,
  regeneratorRuntimePath,
  projectRequire,
}) {
  const compilerOptions = nextConfig.compiler
  const experimental = nextConfig.experimental
  const jsCompilerOptions = jsConfig?.compilerOptions
  const enableDecorators = Boolean(jsCompilerOptions?.experimentalDecorators)
  const emitDecoratorMetadata = Boolean(
    jsCompilerOptions?.emitDecoratorMetadata,
  )
  const useDefineForClassFields = Boolean(
    jsCompilerOptions?.useDefineForClassFields,
  )
  const isPageFile = pagesDir ? filename.startsWith(pagesDir) : false
  const relativeFilePathFromRoot = rootDir
    ? path.relative(rootDir, filename)
    : filename
  const shouldOutputCjs =
    filename.endsWith('.cjs') || NEXT_DIST_CJS_RE.test(filename)

  const options = {
    jsc: {
      externalHelpers: !process.versions.pnp,
      parser: getParserOptions(filename, jsConfig),
      experimental: {
        keepImportAttributes: true,
        emitAssertForImportAttributes: true,
        plugins: resolveSwcPlugins(
          experimental?.swcPlugins,
          rootDir,
          projectRequire,
        ),
        cacheRoot: swcCacheDir,
      },
      transform: {
        legacyDecorator: enableDecorators,
        decoratorMetadata: emitDecoratorMetadata,
        useDefineForClassFields,
        react: {
          importSource:
            jsCompilerOptions?.jsxImportSource ??
            (compilerOptions?.emotion ? '@emotion/react' : 'react'),
          runtime: 'automatic',
          pragmaFrag: 'React.Fragment',
          throwIfNamespace: true,
          development: Boolean(development),
          useBuiltins: true,
          refresh: Boolean(hasReactRefresh),
        },
        optimizer: {
          simplify: false,
          globals: {
            typeofs: {
              window: 'object',
            },
            envs: {
              NODE_ENV: development ? '"development"' : '"production"',
            },
          },
        },
        ...(regeneratorRuntimePath
          ? { regenerator: { importPath: regeneratorRuntimePath } }
          : {}),
      },
    },
    ...(shouldOutputCjs ? { module: { type: 'commonjs' } } : {}),
    removeConsole: compilerOptions?.removeConsole,
    reactRemoveProperties: compilerOptions?.reactRemoveProperties,
    modularizeImports: normalizeModularizeImports(nextConfig.modularizeImports),
    ...(experimental?.optimizePackageImports
      ? {
          autoModularizeImports: {
            packages: experimental.optimizePackageImports,
          },
        }
      : {}),
    relay: compilerOptions?.relay,
    styledJsx: compilerOptions?.styledJsx ?? {
      useLightningcss:
        experimental?.useLightningcss ??
        jsConfig?.experimental?.useLightningcss ??
        false,
    },
    emotion: getEmotionOptions(compilerOptions?.emotion, development),
    styledComponents: getStyledComponentsOptions(
      compilerOptions?.styledComponents,
      development,
    ),
    fontLoaders: {
      fontLoaders: ['next/font/local', 'next/font/google'],
      relativeFilePathFromRoot,
    },
    cjsRequireOptimizer: {
      packages: {
        'next/server': {
          transforms: NEXT_SERVER_CJS_TRANSFORMS,
        },
      },
    },
    // Disable SWC's static RSC import-boundary check (matching Next.js's own
    // `getJestSWCOptions`): SWC runs before Rspack `resolve.alias`, so client
    // stories importing Storybook-mocked `next/headers` / `next/cache` must
    // not be rejected at parse time.
    serverComponents: undefined,
    serverActions: undefined,
    preferEsm: Boolean(esm),
    lintCodemodComments: true,
    debugFunctionName: Boolean(development),
    disableNextSsg: !isPageFile,
    isDevelopment: Boolean(development),
    isServerCompiler: false,
    pagesDir,
    appDir,
    isPageFile,
    ...(supportedBrowsers && supportedBrowsers.length > 0
      ? {
          env: {
            targets: supportedBrowsers,
            ...experimental?.swcEnvOptions,
          },
          cssEnv: {
            targets: supportedBrowsers,
          },
        }
      : {}),
    filename,
    sourceMaps: Boolean(sourceMap),
    inlineSourcesContent: Boolean(sourceMap),
    sourceFileName: filename,
  }

  if (!options.env) {
    options.jsc.target = 'es5'
  }
  if (inputSourceMap) {
    options.inputSourceMap =
      typeof inputSourceMap === 'string'
        ? inputSourceMap
        : JSON.stringify(inputSourceMap)
  }

  return options
}

async function loaderTransform(source, inputSourceMap) {
  const filename = this.resourcePath || ''
  if (filename.endsWith('.d.ts')) {
    return [source, inputSourceMap]
  }

  const loaderOptions =
    typeof this.getOptions === 'function' ? this.getOptions() || {} : {}
  const rootDir = loaderOptions.rootDir || this.rootContext || process.cwd()

  if (maybeExclude(filename, loaderOptions.transpilePackages || [])) {
    const sourceText = Buffer.isBuffer(source)
      ? source.toString('utf8')
      : String(source ?? '')
    if (!FORCE_TRANSPILE_CONDITIONS.test(sourceText)) {
      return [source, inputSourceMap]
    }
  }

  const nextConfig = loaderOptions.nextConfig || {}
  const development =
    this.mode === 'development' ||
    Boolean(nextConfig.experimental?.allowDevelopmentBuild)

  const env = loadNextSwcEnv(rootDir)
  if (typeof env.swc.loadBindings === 'function') {
    await env.swc.loadBindings(Boolean(nextConfig.experimental?.useWasmBinary))
  }

  const swcOptions = buildClientSwcOptions({
    filename,
    rootDir,
    pagesDir: loaderOptions.pagesDir,
    appDir: loaderOptions.appDir,
    development,
    hasReactRefresh: loaderOptions.hasReactRefresh,
    nextConfig,
    jsConfig: loaderOptions.jsConfig,
    supportedBrowsers: loaderOptions.supportedBrowsers,
    swcCacheDir: loaderOptions.swcCacheDir,
    esm: loaderOptions.esm,
    sourceMap: this.sourceMap,
    inputSourceMap,
    regeneratorRuntimePath: env.regeneratorRuntimePath,
    projectRequire: env.projectRequire,
  })

  const output = await env.swc.transform(source, swcOptions)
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
