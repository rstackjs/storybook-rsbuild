import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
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
  configLoadPhase,
  detectNextConfigCaveats,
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
  })

  it('fails fast when installed next major version is not 16', async () => {
    const dir = makeTempDir()
    writeFileSync(join(dir, 'package.json'), '{"name":"old-next"}\n')
    mkdirSync(join(dir, 'node_modules/next'), { recursive: true })
    writeFileSync(
      join(dir, 'node_modules/next/package.json'),
      '{"name":"next","version":"15.5.0"}\n',
    )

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

  it('loads build data standalone in dev & prod, including define-env, aliases, and imagesLoaderFile', async () => {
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
      __NEXT_PRIVATE_RENDER_WORKER: process.env.__NEXT_PRIVATE_RENDER_WORKER,
      NEXT_PUBLIC_FROM_DOTENV: process.env.NEXT_PUBLIC_FROM_DOTENV,
    }
    delete process.env.TURBOPACK
    delete process.env.__NEXT_PRIVATE_RENDER_WORKER
    delete process.env.NEXT_PUBLIC_FROM_DOTENV

    try {
      const devData = await loadNextBuildData(fixtureDir, {
        dev: true,
        expectedConfigFile: join(fixtureDir, 'next.config.mjs'),
      })

      // Env guards restored cleanly; TURBOPACK untouched
      expect(process.env.TURBOPACK).toBeUndefined()
      expect(process.env.__NEXT_PRIVATE_RENDER_WORKER).toBeUndefined()

      // Defines from exempted `next/dist/build/define-env`: NEXT_PUBLIC_*,
      // nextConfig.env, compiler.define, __NEXT_IMAGE_OPTS, process.browser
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

      // Upstream-aligned aliases only (no image-loader or browser-variant aliases)
      expect(devData.alias['@opentelemetry/api']).toContain(
        join('next', 'dist', 'compiled', '@opentelemetry', 'api'),
      )
      expect(
        devData.alias['next/dist/shared/lib/app-router-context'],
      ).toContain('app-router-context.shared-runtime')
      expect(devData.alias['next/dist/shared/lib/image-loader']).toBeUndefined()
      expect(devData.imagesLoaderFile).toBe(
        join(fixtureDir, 'custom-image-loader.js'),
      )

      // Node polyfill toggle defaults to true
      expect(devData.fallbackNodePolyfills).toBe(true)

      // tsconfig path & images flag
      expect(devData.jsConfigPath).toBe(join(fixtureDir, 'tsconfig.json'))
      expect(devData.imagesDisableStaticImports).toBe(true)

      // User transpilePackages (no redundant copy on clientSwcOptions)
      expect(devData.transpilePackages).toEqual(['acme-ui'])
      expect(devData.clientSwcOptions.transpilePackages).toBeUndefined()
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
    } finally {
      for (const [key, val] of Object.entries(saved)) {
        if (val === undefined) delete process.env[key]
        else process.env[key] = val
      }
    }
  })

  it('preserves user next.config errors without message-string retries', async () => {
    const markerFile = join(tmpdir(), `sb-next-retry-count-${Date.now()}.txt`)
    const fixtureDir = createFixture({
      nextConfigMjs: `import { appendFileSync } from 'node:fs'
export default () => {
  appendFileSync(${JSON.stringify(markerFile)}, '1')
  throw new Error('custom failure: only supported with webpack')
}\n`,
    })

    try {
      await expect(
        loadNextBuildData(fixtureDir, { dev: true }),
      ).rejects.toThrow(/custom failure: only supported with webpack/)
      // Must invoke user config function exactly once (no blind retry)
      expect(readFileSync(markerFile, 'utf8')).toBe('1')
    } finally {
      rmSync(markerFile, { force: true })
    }
  })

  it('loads webpack-only options cleanly without setting TURBOPACK', async () => {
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

  it('fails fast when expectedConfigFile does not match what Next.js actually loaded', async () => {
    const fixtureDir = createFixture({
      nextConfigMjs: 'export default { trailingSlash: true }\n',
      extraFiles: {
        'next.config.custom.mjs': 'export default { trailingSlash: false }\n',
      },
    })

    await expect(
      loadNextBuildData(fixtureDir, {
        dev: true,
        expectedConfigFile: join(fixtureDir, 'next.config.custom.mjs'),
      }),
    ).rejects.toThrow(/next\.config\.custom\.mjs.*loaded.*next\.config\.mjs/)

    // Directory with only a non-standard config filename and no standard next.config.*
    const emptyConfigDir = createFixture({
      extraFiles: {
        'next.config.custom.mjs': 'export default {}\n',
      },
    })
    await expect(
      loadNextBuildData(emptyConfigDir, {
        dev: true,
        expectedConfigFile: join(emptyConfigDir, 'next.config.custom.mjs'),
      }),
    ).rejects.toThrow(/no config file was loaded/)
  })

  it('restores __NEXT_PRIVATE_RENDER_WORKER cleanly across concurrent loadNextBuildData calls', async () => {
    const fastDir = createFixture({
      nextConfigMjs: `export default async () => ({ trailingSlash: false })\n`,
    })
    const slowDir = createFixture({
      nextConfigMjs: `export default async () => {
  await new Promise((resolve) => setTimeout(resolve, 40))
  return { trailingSlash: true }
}\n`,
    })

    const savedWorker = process.env.__NEXT_PRIVATE_RENDER_WORKER
    delete process.env.__NEXT_PRIVATE_RENDER_WORKER
    try {
      const [slowData, fastData] = await Promise.all([
        loadNextBuildData(slowDir, { dev: true }),
        loadNextBuildData(fastDir, { dev: true }),
      ])
      expect(slowData.defines['process.env.__NEXT_TRAILING_SLASH']).toBe('true')
      expect(fastData.defines['process.env.__NEXT_TRAILING_SLASH']).toBe(
        'false',
      )
      expect(process.env.__NEXT_PRIVATE_RENDER_WORKER).toBeUndefined()

      // Calling `@next/env.resetEnv()` must NOT resurrect `'defined'` from `initialEnv`
      const nextPkgPath = createRequire(join(fastDir, 'package.json')).resolve(
        'next/package.json',
      )
      const nextEnv = createRequire(nextPkgPath)('@next/env') as {
        resetEnv: () => void
        initialEnv?: Record<string, string | undefined>
      }
      expect(nextEnv.initialEnv?.__NEXT_PRIVATE_RENDER_WORKER).toBeUndefined()
      nextEnv.resetEnv()
      expect(process.env.__NEXT_PRIVATE_RENDER_WORKER).toBeUndefined()
    } finally {
      if (savedWorker === undefined) {
        delete process.env.__NEXT_PRIVATE_RENDER_WORKER
      } else {
        process.env.__NEXT_PRIVATE_RENDER_WORKER = savedWorker
      }
    }
  })

  it('sets fallbackNodePolyfills to false when experimental.fallbackNodePolyfills is false', async () => {
    const fixtureDir = createFixture({
      nextConfigMjs: `export default {
  experimental: {
    fallbackNodePolyfills: false,
  },
}\n`,
    })

    const data = await loadNextBuildData(fixtureDir, { dev: true })
    expect(data.fallbackNodePolyfills).toBe(false)
  })

  it('detects src/pages and src/app as well as repos without pages/ or app/', async () => {
    const srcLayoutDir = createFixture({
      extraFiles: {
        'src/app/page.tsx': 'export default function Page() { return null }\n',
        'src/pages/index.tsx':
          'export default function Index() { return null }\n',
      },
      nextConfigMjs: 'export default {}\n',
    })
    const srcData = await loadNextBuildData(srcLayoutDir, { dev: true })
    expect(srcData.clientSwcOptions.appDir).toBe(join(srcLayoutDir, 'src/app'))
    expect(srcData.clientSwcOptions.pagesDir).toBe(
      join(srcLayoutDir, 'src/pages'),
    )

    const libDir = createFixture({
      jsconfig: {
        compilerOptions: {
          baseUrl: '.',
          paths: { '@ui/*': ['./components/*'] },
        },
      },
      nextConfigMjs: 'export default { trailingSlash: true }\n',
    })
    const libData = await loadNextBuildData(libDir, { dev: true })
    expect(libData.clientSwcOptions.pagesDir).toBeUndefined()
    expect(libData.clientSwcOptions.appDir).toBeUndefined()
    expect(libData.jsConfigPath).toBe(join(libDir, 'jsconfig.json'))
    expect(libData.defines['process.env.__NEXT_TRAILING_SLASH']).toBe('true')
  })
})
