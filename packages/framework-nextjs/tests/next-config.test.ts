import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, rs } from 'rstack/test'
import { logger } from 'storybook/internal/node-logger'
import {
  buildNodePolyfillFallback,
  configLoadPhase,
  detectNextConfigCaveats,
  getNextVersion,
  isWebpackOnlyConfigError,
  loadNextBuildData,
} from '../src/utils/next-config'

const PACKAGE_NODE_MODULES = resolve(__dirname, '../node_modules')

describe('configLoadPhase', () => {
  const PHASES = {
    PHASE_DEVELOPMENT_SERVER: 'phase-development-server',
    PHASE_PRODUCTION_BUILD: 'phase-production-build',
  }

  it('uses PHASE_DEVELOPMENT_SERVER for dev', () => {
    expect(configLoadPhase(true, PHASES)).toBe('phase-development-server')
  })

  it('uses PHASE_PRODUCTION_BUILD for production', () => {
    expect(configLoadPhase(false, PHASES)).toBe('phase-production-build')
  })
})

describe('detectNextConfigCaveats', () => {
  it('returns empty arrays when no unbridged options are set', () => {
    expect(detectNextConfigCaveats(undefined)).toEqual({
      warnings: [],
      infos: [],
    })
    expect(
      detectNextConfigCaveats({
        turbopack: { rules: {}, resolveExtensions: [] },
        sassOptions: {},
      }),
    ).toEqual({ warnings: [], infos: [] })
  })

  it('warns when next.config defines a webpack() function', () => {
    const { warnings, infos } = detectNextConfigCaveats({
      webpack: (cfg: any) => cfg,
    })
    expect(infos).toEqual([])
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('next.config.webpack()')
    expect(warnings[0]).toContain('rsbuildFinal')
    expect(warnings[0]).toContain('#customizing-rsbuild--rspack')
  })

  it('warns on turbopack and experimental.turbo config keys', () => {
    const { warnings } = detectNextConfigCaveats({
      turbopack: { rules: { '*.svg': { loaders: ['@svgr/webpack'] } } },
      experimental: { turbo: { resolveAlias: { underscore: 'lodash' } } },
    })
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('turbopack.rules')
    expect(warnings[0]).toContain('experimental.turbo.resolveAlias')
    expect(warnings[0]).toContain('rsbuildFinal')
  })

  it('emits an info note when sassOptions is configured', () => {
    const { warnings, infos } = detectNextConfigCaveats({
      sassOptions: { includePaths: ['./styles'] },
    })
    expect(warnings).toEqual([])
    expect(infos).toHaveLength(1)
    expect(infos[0]).toContain('@rsbuild/plugin-sass')
    expect(infos[0]).toContain('#sass--less')
  })
})

describe('isWebpackOnlyConfigError', () => {
  it('matches Next.js Turbopack/webpack-only config validation errors', () => {
    expect(
      isWebpackOnlyConfigError(
        new Error(
          'The "sassOptions.functions" option is not supported when using Turbopack.',
        ),
      ),
    ).toBe(true)
    expect(
      isWebpackOnlyConfigError(
        new Error(
          '`experimental.cssChunking: "strict"` is only supported with webpack.',
        ),
      ),
    ).toBe(true)
    expect(isWebpackOnlyConfigError(new Error('SyntaxError in config'))).toBe(
      false,
    )
    expect(isWebpackOnlyConfigError('not an error')).toBe(false)
  })
})

describe('buildNodePolyfillFallback', () => {
  const pkgRequire = createRequire(resolve(__dirname, '../package.json'))

  it('resolves all 22 Next.js browser polyfills when enabled', () => {
    const fallback = buildNodePolyfillFallback(pkgRequire, false)
    expect(Object.keys(fallback)).toHaveLength(22)
    expect(fallback.buffer).toContain('next')
    expect(fallback.stream).toContain('stream-browserify')
    expect(fallback.process).toContain('polyfills')
    expect(fallback.setImmediate).toContain('setimmediate')
  })

  it('maps all 22 entries to false when fallbackNodePolyfills is disabled', () => {
    const fallback = buildNodePolyfillFallback(pkgRequire, true)
    expect(Object.keys(fallback)).toHaveLength(22)
    expect(Object.values(fallback).every((v) => v === false)).toBe(true)
  })
})

describe('loadNextBuildData fail-fast checks', () => {
  const tempDirs: string[] = []
  const makeTempDir = () => {
    const dir = mkdtempSync(join(tmpdir(), 'sb-next-config-test-'))
    tempDirs.push(dir)
    return dir
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true })
    }
  })

  it('fails fast when next is not resolvable from projectDir', async () => {
    const dir = makeTempDir()
    writeFileSync(join(dir, 'package.json'), '{"name":"empty"}\n')
    await expect(loadNextBuildData(dir, { dev: true })).rejects.toThrow(
      /could not resolve "next"/,
    )
    expect(getNextVersion(dir)).toBeNull()
  })

  it('fails fast when installed next major version is not 16', async () => {
    const dir = makeTempDir()
    writeFileSync(join(dir, 'package.json'), '{"name":"old-next"}\n')
    mkdirSync(join(dir, 'node_modules/next'), { recursive: true })
    writeFileSync(
      join(dir, 'node_modules/next/package.json'),
      '{"name":"next","version":"15.5.0"}\n',
    )

    expect(getNextVersion(dir)).toEqual([15, 5])
    await expect(loadNextBuildData(dir, { dev: true })).rejects.toThrow(
      /requires Next\.js 16.*found next@15\.5\.0/,
    )
  })
})

describe('loadNextBuildData — standalone Next.js 16 assembly', () => {
  const tempDirs: string[] = []
  let warnSpy: ReturnType<typeof rs.spyOn>
  let infoSpy: ReturnType<typeof rs.spyOn>
  let errorSpy: ReturnType<typeof rs.spyOn>
  let consoleWarnSpy: ReturnType<typeof rs.spyOn>

  const createFixture = (opts: {
    nextConfigMjs?: string
    withAppDir?: boolean
    withPagesDir?: boolean
    envFile?: string
    tsconfig?: Record<string, unknown>
    jsconfig?: Record<string, unknown>
    extraFiles?: Record<string, string>
  }) => {
    const dir = mkdtempSync(join(tmpdir(), 'sb-next-standalone-'))
    tempDirs.push(dir)
    writeFileSync(join(dir, 'package.json'), '{"name":"fixture-app"}\n')
    symlinkSync(PACKAGE_NODE_MODULES, join(dir, 'node_modules'), 'dir')

    if (opts.withAppDir) {
      mkdirSync(join(dir, 'app'), { recursive: true })
      writeFileSync(
        join(dir, 'app/page.tsx'),
        'export default function Page() { return null }\n',
      )
    }
    if (opts.withPagesDir) {
      mkdirSync(join(dir, 'pages'), { recursive: true })
      writeFileSync(
        join(dir, 'pages/index.tsx'),
        'export default function Index() { return null }\n',
      )
    }
    if (opts.nextConfigMjs !== undefined) {
      writeFileSync(join(dir, 'next.config.mjs'), opts.nextConfigMjs)
    }
    if (opts.envFile !== undefined) {
      writeFileSync(join(dir, '.env'), opts.envFile)
    }
    if (opts.tsconfig !== undefined) {
      writeFileSync(
        join(dir, 'tsconfig.json'),
        JSON.stringify(opts.tsconfig, null, 2),
      )
    }
    if (opts.jsconfig !== undefined) {
      writeFileSync(
        join(dir, 'jsconfig.json'),
        JSON.stringify(opts.jsconfig, null, 2),
      )
    }
    for (const [relPath, content] of Object.entries(opts.extraFiles ?? {})) {
      const fullPath = join(dir, relPath)
      mkdirSync(resolve(fullPath, '..'), { recursive: true })
      writeFileSync(fullPath, content)
    }
    return dir
  }

  beforeEach(() => {
    warnSpy = rs.spyOn(logger, 'warn').mockImplementation(() => {})
    infoSpy = rs.spyOn(logger, 'info').mockImplementation(() => {})
    errorSpy = rs.spyOn(logger, 'error').mockImplementation(() => {})
    consoleWarnSpy = rs.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    warnSpy.mockRestore()
    infoSpy.mockRestore()
    errorSpy.mockRestore()
    consoleWarnSpy.mockRestore()
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true })
    }
  })

  it('loads build data standalone without next-rspack in dev & prod, including env, defines, aliases, and finalTranspilePackages', async () => {
    const fixtureDir = createFixture({
      withAppDir: true,
      envFile: 'NEXT_PUBLIC_FROM_DOTENV=hello-dotenv\n',
      tsconfig: {
        compilerOptions: {
          baseUrl: '.',
          paths: { '@/*': ['./src/*'] },
        },
      },
      extraFiles: {
        'custom-image-loader.js': 'export default ({ src }) => src\n',
      },
      nextConfigMjs: `export default {
  transpilePackages: ['acme-ui'],
  experimental: {
    optimizePackageImports: ['@acme/barrel-pkg'],
  },
  images: {
    disableStaticImages: true,
    loader: 'custom',
    loaderFile: './custom-image-loader.js',
  },
  env: {
    NEXT_PUBLIC_FROM_CONFIG: 'hello-from-config',
    CUSTOM_NEXT_ENV: 'custom-val',
  },
  compiler: {
    define: {
      __CUSTOM_DEFINE__: '42',
    },
  },
  webpack(config) {
    throw new Error('next.config.webpack() must NEVER be executed!')
  },
}\n`,
    })

    const saved = {
      TURBOPACK: process.env.TURBOPACK,
      NEXT_RSPACK: process.env.NEXT_RSPACK,
      RSPACK_CONFIG_VALIDATE: process.env.RSPACK_CONFIG_VALIDATE,
      __NEXT_PRIVATE_RENDER_WORKER: process.env.__NEXT_PRIVATE_RENDER_WORKER,
      NEXT_PUBLIC_FROM_DOTENV: process.env.NEXT_PUBLIC_FROM_DOTENV,
    }
    delete process.env.TURBOPACK
    delete process.env.NEXT_RSPACK
    delete process.env.RSPACK_CONFIG_VALIDATE
    delete process.env.__NEXT_PRIVATE_RENDER_WORKER
    delete process.env.NEXT_PUBLIC_FROM_DOTENV

    try {
      const devData = await loadNextBuildData(fixtureDir, { dev: true })

      // Env guards restored cleanly
      expect(process.env.TURBOPACK).toBeUndefined()
      expect(process.env.NEXT_RSPACK).toBeUndefined()
      expect(process.env.RSPACK_CONFIG_VALIDATE).toBeUndefined()
      expect(process.env.__NEXT_PRIVATE_RENDER_WORKER).toBeUndefined()

      // Defines from getDefineEnv(): NEXT_PUBLIC_*, nextConfig.env, compiler.define, __NEXT_*
      expect(devData.defines['process.env.NEXT_PUBLIC_FROM_DOTENV']).toBe(
        '"hello-dotenv"',
      )
      expect(devData.defines['process.env.NEXT_PUBLIC_FROM_CONFIG']).toBe(
        '"hello-from-config"',
      )
      expect(devData.defines['process.env.CUSTOM_NEXT_ENV']).toBe(
        '"custom-val"',
      )
      expect(devData.defines.__CUSTOM_DEFINE__).toBe('"42"')
      expect(devData.defines['process.env.__NEXT_IMAGE_OPTS']).toBeDefined()
      expect(devData.defines['process.browser']).toBe('true')

      // Aliases (upstream-aligned + loaderFile + browserVariantModules)
      expect(devData.alias['@opentelemetry/api']).toContain(
        join('next', 'dist', 'compiled', '@opentelemetry', 'api'),
      )
      expect(
        devData.alias['next/dist/shared/lib/app-router-context'],
      ).toContain('app-router-context.shared-runtime')
      expect(devData.alias.url).toContain('native-url')
      expect(devData.alias.setimmediate).toContain('setimmediate')
      expect(devData.alias['next/dist/shared/lib/image-loader']).toBe(
        join(fixtureDir, 'custom-image-loader.js'),
      )
      expect(devData.alias['next/dist/shared/lib/image-loader.js']).toBe(
        join(fixtureDir, 'custom-image-loader.js'),
      )
      expect(
        Object.keys(devData.alias).some((k) =>
          k.endsWith('server-async-storage.js$'),
        ),
      ).toBe(true)

      // Fallbacks & bufferModulePath
      expect(Object.keys(devData.fallback)).toHaveLength(22)
      expect(devData.bufferModulePath).toContain(
        join('next', 'dist', 'compiled', 'buffer'),
      )

      // tsconfig path & images flag
      expect(devData.jsConfigPath).toBe(join(fixtureDir, 'tsconfig.json'))
      expect(devData.imagesDisableStaticImports).toBe(true)

      // User transpilePackages vs SWC finalTranspilePackages
      expect(devData.transpilePackages).toEqual(['acme-ui'])
      expect(devData.clientSwcOptions.transpilePackages).toEqual(
        expect.arrayContaining(['acme-ui', 'geist', '@acme/barrel-pkg']),
      )
      expect(devData.clientSwcOptions.compilerType).toBe('client')
      expect(devData.clientSwcOptions.isServer).toBe(false)
      expect(devData.clientSwcOptions.serverComponents).toBe(false)
      expect(devData.clientSwcOptions.esm).toBe(false)
      expect(devData.clientSwcOptions.hasReactRefresh).toBe(true)
      expect(devData.clientSwcOptions.rootDir).toBe(fixtureDir)
      expect(devData.clientSwcOptions.appDir).toBe(join(fixtureDir, 'app'))

      // Warned about unexecuted webpack() hook
      expect(
        warnSpy.mock.calls.some((args) =>
          String(args[0]).includes('next.config.webpack()'),
        ),
      ).toBe(true)

      // Production mode check
      const prodData = await loadNextBuildData(fixtureDir, { dev: false })
      expect(prodData.clientSwcOptions.hasReactRefresh).toBe(false)
      expect(prodData.clientSwcOptions.serverComponents).toBe(false)
    } finally {
      for (const [key, val] of Object.entries(saved)) {
        if (val === undefined) delete process.env[key]
        else process.env[key] = val
      }
    }
  })

  it('tolerates withRspack()-style configs via TURBOPACK=auto and restores mutated env vars', async () => {
    const fixtureDir = createFixture({
      nextConfigMjs: `function mockWithRspack(config) {
  if (process.env.TURBOPACK !== 'auto' && !process.env.NEXT_RSPACK) {
    throw new Error('withRspack requires TURBOPACK=auto or NEXT_RSPACK')
  }
  delete process.env.TURBOPACK
  process.env.NEXT_RSPACK = 'true'
  process.env.RSPACK_CONFIG_VALIDATE = 'loose'
  return config
}
export default mockWithRspack({
  transpilePackages: ['wallet-ui'],
})\n`,
    })

    const saved = {
      TURBOPACK: process.env.TURBOPACK,
      NEXT_RSPACK: process.env.NEXT_RSPACK,
      RSPACK_CONFIG_VALIDATE: process.env.RSPACK_CONFIG_VALIDATE,
      __NEXT_PRIVATE_RENDER_WORKER: process.env.__NEXT_PRIVATE_RENDER_WORKER,
    }
    delete process.env.TURBOPACK
    delete process.env.NEXT_RSPACK
    delete process.env.RSPACK_CONFIG_VALIDATE
    delete process.env.__NEXT_PRIVATE_RENDER_WORKER

    try {
      const data = await loadNextBuildData(fixtureDir, { dev: true })
      expect(data.transpilePackages).toEqual(['wallet-ui'])
      // Mutations performed by withRspack inside next.config must NOT leak out
      expect(process.env.TURBOPACK).toBeUndefined()
      expect(process.env.NEXT_RSPACK).toBeUndefined()
      expect(process.env.RSPACK_CONFIG_VALIDATE).toBeUndefined()
      expect(process.env.__NEXT_PRIVATE_RENDER_WORKER).toBeUndefined()
    } finally {
      for (const [key, val] of Object.entries(saved)) {
        if (val === undefined) delete process.env[key]
        else process.env[key] = val
      }
    }
  })

  it('loads Turbopack-only experimental flags cleanly via TURBOPACK=auto', async () => {
    const fixtureDir = createFixture({
      nextConfigMjs: `export default {
  reactCompiler: true,
  experimental: {
    turbopackRustReactCompiler: true,
  },
}\n`,
    })

    const savedTurbopack = process.env.TURBOPACK
    delete process.env.TURBOPACK
    try {
      const data = await loadNextBuildData(fixtureDir, { dev: true })
      expect(data.clientSwcOptions.nextConfig.reactCompiler).toBe(true)
      expect(process.env.TURBOPACK).toBeUndefined()
    } finally {
      if (savedTurbopack === undefined) delete process.env.TURBOPACK
      else process.env.TURBOPACK = savedTurbopack
    }
  })

  it('retries without TURBOPACK when next.config uses a Webpack-only option', async () => {
    const fixtureDir = createFixture({
      nextConfigMjs: `export default {
  experimental: {
    cssChunking: 'strict',
  },
  transpilePackages: ['webpack-only-pkg'],
}\n`,
    })

    const savedTurbopack = process.env.TURBOPACK
    delete process.env.TURBOPACK
    try {
      const data = await loadNextBuildData(fixtureDir, { dev: true })
      expect(data.transpilePackages).toEqual(['webpack-only-pkg'])
      expect(process.env.TURBOPACK).toBeUndefined()
    } finally {
      if (savedTurbopack === undefined) delete process.env.TURBOPACK
      else process.env.TURBOPACK = savedTurbopack
    }
  })

  it('maps all 22 Node fallbacks to false when experimental.fallbackNodePolyfills is false', async () => {
    const fixtureDir = createFixture({
      nextConfigMjs: `export default {
  experimental: {
    fallbackNodePolyfills: false,
  },
}\n`,
    })

    const data = await loadNextBuildData(fixtureDir, { dev: true })
    expect(Object.keys(data.fallback)).toHaveLength(22)
    expect(Object.values(data.fallback).every((v) => v === false)).toBe(true)
    expect(data.bufferModulePath).toContain(
      join('next', 'dist', 'compiled', 'buffer'),
    )
  })

  it('loads cleanly in a component-library repo without pages/ or app/ directories', async () => {
    const fixtureDir = createFixture({
      withAppDir: false,
      withPagesDir: false,
      jsconfig: {
        compilerOptions: {
          baseUrl: '.',
          paths: { '@ui/*': ['./components/*'] },
        },
      },
      nextConfigMjs: `export default {
  trailingSlash: true,
}\n`,
    })

    const data = await loadNextBuildData(fixtureDir, { dev: true })
    expect(data.clientSwcOptions.pagesDir).toBeUndefined()
    expect(data.clientSwcOptions.appDir).toBeUndefined()
    expect(data.jsConfigPath).toBe(join(fixtureDir, 'jsconfig.json'))
    expect(data.defines['process.env.__NEXT_TRAILING_SLASH']).toBe('true')
  })
})
