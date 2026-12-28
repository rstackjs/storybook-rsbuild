import {
  createRsbuild,
  mergeRsbuildConfig,
  type RsbuildConfig,
} from '@rsbuild/core'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { afterEach, beforeEach, describe, expect, it, rs } from 'rstack/test'
import { logger } from 'storybook/internal/node-logger'
import { rsbuildFinal } from '../src/preset'

const PACKAGE_NODE_MODULES = resolve(__dirname, '../node_modules')
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

function collectJsOutput(distDir: string): string {
  const parts: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
      } else if (entry.name.endsWith('.js')) {
        parts.push(readFileSync(full, 'utf8'))
      }
    }
  }
  walk(distDir)
  return parts.join('\n')
}

function makePresetOptions({
  configType = 'PRODUCTION',
  frameworkOptions = {},
  features = {},
}: {
  configType?: 'DEVELOPMENT' | 'PRODUCTION'
  frameworkOptions?: Record<string, unknown>
  features?: Record<string, unknown>
} = {}) {
  return {
    configType,
    features,
    typescriptOptions: { reactDocgen: false },
    presets: {
      apply: async (key: string) => {
        if (key === 'frameworkOptions') return frameworkOptions
        if (key === 'typescript') return { reactDocgen: false }
        return undefined
      },
    },
  } as any
}

function setupNodeModules(
  projectDir: string,
  extraPackages?: Record<string, Record<string, string>>,
) {
  const nm = join(projectDir, 'node_modules')
  mkdirSync(nm, { recursive: true })
  // Link individual installed deps so real custom packages can live directly
  // inside `node_modules/<pkg>` without being symlinked outside `node_modules`.
  for (const entry of readdirSync(PACKAGE_NODE_MODULES)) {
    const src = join(PACKAGE_NODE_MODULES, entry)
    const dst = join(nm, entry)
    symlinkSync(src, dst, 'dir')
  }
  for (const [pkgName, files] of Object.entries(extraPackages ?? {})) {
    const pkgDir = join(nm, pkgName)
    mkdirSync(pkgDir, { recursive: true })
    for (const [relPath, content] of Object.entries(files)) {
      const full = join(pkgDir, relPath)
      mkdirSync(resolve(full, '..'), { recursive: true })
      writeFileSync(full, content)
    }
  }
}

describe('framework-nextjs Rsbuild preset integration', () => {
  const tempDirs: string[] = []
  let warnSpy: ReturnType<typeof rs.spyOn>
  let infoSpy: ReturnType<typeof rs.spyOn>
  let errorSpy: ReturnType<typeof rs.spyOn>
  let consoleWarnSpy: ReturnType<typeof rs.spyOn>
  let consoleErrorSpy: ReturnType<typeof rs.spyOn>

  const makeTempDir = (prefix: string) => {
    const dir = mkdtempSync(join(tmpdir(), prefix))
    tempDirs.push(dir)
    return dir
  }

  beforeEach(() => {
    warnSpy = rs.spyOn(logger, 'warn').mockImplementation(() => {})
    infoSpy = rs.spyOn(logger, 'info').mockImplementation(() => {})
    errorSpy = rs.spyOn(logger, 'error').mockImplementation(() => {})
    consoleWarnSpy = rs.spyOn(console, 'warn').mockImplementation(() => {})
    consoleErrorSpy = rs.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    warnSpy.mockRestore()
    infoSpy.mockRestore()
    errorSpy.mockRestore()
    consoleWarnSpy.mockRestore()
    consoleErrorSpy.mockRestore()
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true })
    }
  })

  async function buildFixture({
    cwd,
    entryFile,
    distDir,
    baseConfig = {},
    configType = 'PRODUCTION',
    frameworkOptions = {},
    features = {},
  }: {
    cwd: string
    entryFile: string
    distDir: string
    baseConfig?: RsbuildConfig
    configType?: 'DEVELOPMENT' | 'PRODUCTION'
    frameworkOptions?: Record<string, unknown>
    features?: Record<string, unknown>
  }) {
    const prevCwd = process.cwd()
    process.chdir(cwd)
    try {
      const initialConfig = mergeRsbuildConfig(
        {
          root: cwd,
          source: {
            entry: { index: entryFile },
            define: {
              'process.env.NODE_ENV': JSON.stringify(
                features.developmentModeForBuild || configType === 'DEVELOPMENT'
                  ? 'development'
                  : 'production',
              ),
            },
          },
          output: {
            distPath: { root: distDir },
            minify: false,
            filenameHash: false,
          },
          tools: {
            // Mirrors builder-rsbuild's single bugfixes function entry.
            swc: (cfg) => {
              cfg.env ??= {}
              cfg.env.bugfixes ??= true
            },
          },
        },
        baseConfig,
      )

      const finalConfig = await rsbuildFinal(
        initialConfig as any,
        makePresetOptions({ configType, frameworkOptions, features }),
      )
      const rsbuild = await createRsbuild({
        cwd,
        rsbuildConfig: finalConfig as any,
      })
      await rsbuild.build()
      return collectJsOutput(distDir)
    } finally {
      process.chdir(prevCwd)
    }
  }

  it('H1: preserves features.developmentModeForBuild in production builds without enabling Fast Refresh', async () => {
    const dir = makeTempDir('sb-next-h1-')
    writeFileSync(join(dir, 'package.json'), '{"name":"h1-app"}\n')
    writeFileSync(join(dir, 'next.config.mjs'), 'export default {}\n')
    setupNodeModules(dir)
    const entry = join(dir, 'index.tsx')
    writeFileSync(
      entry,
      `export const ENV_MARKER = 'MODE:' + process.env.NODE_ENV\nexport const Comp = () => <div>{ENV_MARKER}</div>\n`,
    )

    const devBuildJs = await buildFixture({
      cwd: dir,
      entryFile: entry,
      distDir: join(dir, 'dist-dev-mode'),
      configType: 'PRODUCTION',
      features: { developmentModeForBuild: true },
    })
    expect(devBuildJs).toContain('"development"')
    expect(devBuildJs).not.toContain('"production"')
    expect(devBuildJs).not.toContain('$RefreshReg$')

    const prodBuildJs = await buildFixture({
      cwd: dir,
      entryFile: entry,
      distDir: join(dir, 'dist-prod-mode'),
      configType: 'PRODUCTION',
      features: { developmentModeForBuild: false },
    })
    expect(prodBuildJs).toContain('"production"')
    expect(prodBuildJs).not.toContain('$RefreshReg$')
  })

  it('H2: compiles node_modules packages matched only by user source.include and warns on custom tools.swc', async () => {
    const dir = makeTempDir('sb-next-h2-')
    writeFileSync(join(dir, 'package.json'), '{"name":"h2-app"}\n')
    writeFileSync(join(dir, 'next.config.mjs'), 'export default {}\n')
    setupNodeModules(dir, {
      'app-ui': {
        'package.json': '{"name":"app-ui","main":"./button.tsx"}\n',
        'button.tsx':
          'export const AppButton = ({ text }: { text: string }) => <button>{text}</button>\n',
        'card.js':
          'export const AppCard = () => <section>from-source-include-js</section>\n',
      },
    })
    const entry = join(dir, 'index.tsx')
    writeFileSync(
      entry,
      `import { AppButton } from 'app-ui'\nimport { AppCard } from 'app-ui/card'\nexport const out = [AppButton({ text: 'ok' }), AppCard()]\n`,
    )

    const builtJs = await buildFixture({
      cwd: dir,
      entryFile: entry,
      distDir: join(dir, 'dist'),
      baseConfig: {
        source: {
          include: [/app-ui/],
        },
        tools: {
          swc: {
            jsc: {
              transform: {
                react: {
                  importSource: '@emotion/react',
                },
              },
            },
          },
        },
      },
    })

    expect(builtJs).toContain('from-source-include-js')
    expect(builtJs).not.toContain('<section>')
    expect(
      warnSpy.mock.calls.some((args) => String(args[0]).includes('tools.swc')),
    ).toBe(true)
  })

  it('M7: transpilePackages is genuinely required for real node_modules JS with JSX (negative & positive control)', async () => {
    const createTranspileFixture = (nextConfigSource: string) => {
      const dir = makeTempDir('sb-next-transpile-')
      writeFileSync(join(dir, 'package.json'), '{"name":"transpile-app"}\n')
      writeFileSync(join(dir, 'next.config.mjs'), nextConfigSource)
      setupNodeModules(dir, {
        'acme-jsx-pkg': {
          'package.json': '{"name":"acme-jsx-pkg","main":"./index.js"}\n',
          'index.js':
            'export const AcmeBadge = () => <span>transpiled-from-real-node-modules</span>\n',
        },
      })
      const entry = join(dir, 'index.tsx')
      writeFileSync(
        entry,
        `import { AcmeBadge } from 'acme-jsx-pkg'\nexport const render = () => <AcmeBadge />\n`,
      )
      return { dir, entry }
    }

    // Negative control: without transpilePackages, node_modules JS containing
    // JSX is not compiled by next-swc-loader and Rspack fails to parse it.
    const neg = createTranspileFixture('export default {}\n')
    await expect(
      buildFixture({
        cwd: neg.dir,
        entryFile: neg.entry,
        distDir: join(neg.dir, 'dist'),
      }),
    ).rejects.toThrow()

    // Positive control: adding `transpilePackages: ['acme-jsx-pkg']` routes
    // the real node_modules JS file through next-swc-loader and succeeds.
    const pos = createTranspileFixture(
      `export default { transpilePackages: ['acme-jsx-pkg'] }\n`,
    )
    const builtJs = await buildFixture({
      cwd: pos.dir,
      entryFile: pos.entry,
      distDir: join(pos.dir, 'dist'),
    })
    expect(builtJs).toContain('transpiled-from-real-node-modules')
  })

  it('M3: preserves Rsbuild ?url and ?inline image queries while plain imports emit StaticImageData', async () => {
    const dir = makeTempDir('sb-next-m3-')
    writeFileSync(join(dir, 'package.json'), '{"name":"m3-app"}\n')
    writeFileSync(join(dir, 'next.config.mjs'), 'export default {}\n')
    setupNodeModules(dir)
    writeFileSync(join(dir, 'pixel.png'), TINY_PNG)
    const entry = join(dir, 'index.ts')
    writeFileSync(
      entry,
      `import plainImg from './pixel.png'\nimport urlImg from './pixel.png?url'\nimport inlineImg from './pixel.png?inline'\nconsole.log({ plainImg, urlImg, inlineImg })\n`,
    )

    const builtJs = await buildFixture({
      cwd: dir,
      entryFile: entry,
      distDir: join(dir, 'dist'),
    })

    // Plain import emits StaticImageData with blurDataURL + width/height
    expect(builtJs).toContain('blurDataURL')
    expect(builtJs).toContain('width: 1')
    expect(builtJs).toContain('height: 1')
    // ?inline emits a data URI string
    expect(builtJs).toContain('data:image/png;base64,')
    // ?url emits a plain asset path string (separate from StaticImageData)
    expect(builtJs).toMatch(/static\/image\/pixel\.png/)
  })

  it('B1 + H1: keeps CSS url(../...) assets inside output.path and resolves new URL(..., import.meta.url) to a URL string', async () => {
    const outer = makeTempDir('sb-next-b1-h1-')
    const sharedDir = join(outer, 'shared')
    const nestedRoot = join(outer, 'a/b/c/app')
    const distDir = join(nestedRoot, 'storybook-static')
    mkdirSync(sharedDir, { recursive: true })
    mkdirSync(nestedRoot, { recursive: true })

    // Shared image four levels above the app root (would traverse outside distDir if `[path]` were used)
    writeFileSync(join(sharedDir, 'outside.png'), TINY_PNG)
    writeFileSync(join(nestedRoot, 'logo.png'), TINY_PNG)
    writeFileSync(join(nestedRoot, 'package.json'), '{"name":"b1-h1-app"}\n')
    writeFileSync(join(nestedRoot, 'next.config.mjs'), 'export default {}\n')
    setupNodeModules(nestedRoot)

    writeFileSync(
      join(nestedRoot, 'styles.css'),
      `.hero { background-image: url('../../../../shared/outside.png'); }\n`,
    )
    const entry = join(nestedRoot, 'index.ts')
    writeFileSync(
      entry,
      `import './styles.css'
import plainImg from './logo.png'
import urlQueryImg from './logo.png?url'
import inlineQueryImg from './logo.png?inline'
import rawQueryImg from './logo.png?raw'
const metaUrl = new URL('./logo.png', import.meta.url).href
globalThis.__SB_ASSET_CHECK__ = {
  plainImg,
  urlQueryImg,
  inlineQueryImg,
  rawQueryImgType: typeof rawQueryImg,
  metaUrl,
}
`,
    )

    const builtJs = await buildFixture({
      cwd: nestedRoot,
      entryFile: entry,
      distDir,
      baseConfig: {
        performance: {
          chunkSplit: {
            strategy: 'all-in-one',
          },
        },
      },
    })

    // B1: zero files escaped outside `distDir` into `outer/`
    const walkFiles = (root: string, base = root): string[] => {
      const files: string[] = []
      for (const item of readdirSync(root, { withFileTypes: true })) {
        const full = join(root, item.name)
        if (item.isDirectory()) {
          if (item.name === 'node_modules') continue
          files.push(...walkFiles(full, base))
        } else {
          files.push(full.slice(base.length + 1).replaceAll('\\', '/'))
        }
      }
      return files
    }

    const outerFiles = walkFiles(outer)
    const emittedStaticMedia = outerFiles.filter((f) =>
      f.includes('static/media/'),
    )
    expect(emittedStaticMedia.length).toBeGreaterThanOrEqual(2)
    for (const file of emittedStaticMedia) {
      expect(file.startsWith('a/b/c/app/storybook-static/static/media/')).toBe(
        true,
      )
      expect(file).not.toContain('..')
    }
    expect(
      emittedStaticMedia.some((f) =>
        /storybook-static\/static\/media\/outside\.[a-f0-9]{8}\.png$/.test(f),
      ),
    ).toBe(true)
    expect(
      emittedStaticMedia.some((f) =>
        /storybook-static\/static\/media\/logo\.[a-f0-9]{8}\.png$/.test(f),
      ),
    ).toBe(true)

    // H1: executing the bundle confirms `new URL('./logo.png', import.meta.url).href`
    // resolves to a real `static/media/logo.<hash>.png` URL (never `[object Module]`),
    // while bare import still yields `StaticImageData` and `?url`/`?inline`/`?raw` stay intact.
    const sandbox: Record<string, any> = {
      URL,
      console,
      document: {
        currentScript: { src: 'https://preview.test/index.js' },
        head: { appendChild: () => {} },
        createElement: () => ({}),
      },
      location: { href: 'https://preview.test/' },
    }
    sandbox.globalThis = sandbox
    sandbox.window = sandbox
    sandbox.self = sandbox
    runInNewContext(builtJs, sandbox)

    const result = sandbox.__SB_ASSET_CHECK__ as {
      plainImg: {
        src: string
        width: number
        height: number
        blurDataURL: string
      }
      urlQueryImg: string
      inlineQueryImg: string
      rawQueryImgType: string
      metaUrl: string
    }
    expect(result.metaUrl).toMatch(/static\/media\/logo\.[a-f0-9]{8}\.png$/)
    expect(result.metaUrl).not.toContain('object')
    expect(result.plainImg).toMatchObject({ width: 1, height: 1 })
    expect(result.plainImg.src).toMatch(
      /static\/media\/logo\.[a-f0-9]{8}\.png$/,
    )
    expect(result.urlQueryImg).toMatch(/static\/image\/logo\.png$/)
    expect(result.inlineQueryImg).toMatch(/^data:image\/png;base64,/)
    expect(result.rawQueryImgType).toBe('string')
  })

  it('M7: wires real images.loaderFile end-to-end through sb-original/next-image-loader and executes getImageProps', async () => {
    const dir = makeTempDir('sb-next-loader-file-')
    writeFileSync(join(dir, 'package.json'), '{"name":"loader-app"}\n')
    writeFileSync(
      join(dir, 'cdn-loader.js'),
      `export default function cdnLoader({ src, width, quality }) {\n  return 'https://cdn.custom.test' + src + '?cdnw=' + width + '&q=' + (quality || 75)\n}\n`,
    )
    writeFileSync(
      join(dir, 'next.config.mjs'),
      `export default { images: { loader: 'custom', loaderFile: './cdn-loader.js' } }\n`,
    )
    setupNodeModules(dir)
    const entry = join(dir, 'index.tsx')
    writeFileSync(
      entry,
      `import Image, { getImageProps } from 'next/image'
globalThis.__SB_IMAGE_PROPS__ = getImageProps({ src: '/hero.png', alt: 'Hero', width: 200, height: 100 })
export { Image }
`,
    )

    const builtJs = await buildFixture({
      cwd: dir,
      entryFile: entry,
      distDir: join(dir, 'dist'),
      baseConfig: {
        performance: {
          chunkSplit: {
            strategy: 'all-in-one',
          },
        },
      },
    })

    const sandbox: Record<string, any> = {
      console,
      document: {
        documentElement: { dataset: {}, removeAttribute: () => {} },
        getElementsByTagName: () => [],
      },
      process: { env: {} },
    }
    sandbox.globalThis = sandbox
    sandbox.window = sandbox
    sandbox.self = sandbox
    runInNewContext(builtJs, sandbox)

    const result = sandbox.__SB_IMAGE_PROPS__ as {
      props: { src: string; srcSet?: string; width?: number; height?: number }
    }
    expect(result?.props?.src).toBe(
      'https://cdn.custom.test/hero.png?cdnw=640&q=75',
    )
    expect(result?.props?.srcSet).toContain(
      'https://cdn.custom.test/hero.png?cdnw=256&q=75 1x',
    )
    expect(result?.props?.srcSet).toContain(
      'https://cdn.custom.test/hero.png?cdnw=640&q=75 2x',
    )
  })

  it('M2: runs PostCSS preflight against final api.context.rootPath when user rsbuildFinal overrides root', async () => {
    const outer = makeTempDir('sb-next-final-root-')
    const cwdDir = join(outer, 'host')
    const overriddenRoot = join(outer, 'custom-root')
    mkdirSync(cwdDir, { recursive: true })
    mkdirSync(overriddenRoot, { recursive: true })

    writeFileSync(join(cwdDir, 'package.json'), '{"name":"host"}\n')
    writeFileSync(join(cwdDir, 'next.config.mjs'), 'export default {}\n')
    setupNodeModules(cwdDir)

    writeFileSync(
      join(overriddenRoot, 'package.json'),
      '{"name":"custom-root"}\n',
    )
    const badPostcss = join(overriddenRoot, 'postcss.config.mjs')
    writeFileSync(
      badPostcss,
      `export default { plugins: ['@tailwindcss/postcss'] }\n`,
    )
    const entry = join(overriddenRoot, 'index.ts')
    writeFileSync(entry, 'export const ok = true\n')

    const prevCwd = process.cwd()
    process.chdir(cwdDir)
    try {
      const frameworkConfig = await rsbuildFinal(
        {
          root: cwdDir,
          source: { entry: { index: entry } },
        },
        makePresetOptions({ configType: 'PRODUCTION' }),
      )

      // Simulate user `.storybook/main.ts` `rsbuildFinal` changing `root`
      // after `framework-nextjs`'s `rsbuildFinal` already returned.
      const userFinalConfig = mergeRsbuildConfig(frameworkConfig as any, {
        root: overriddenRoot,
      })
      const rsbuild = await createRsbuild({
        cwd: cwdDir,
        rsbuildConfig: userFinalConfig,
      })

      await expect(rsbuild.initConfigs()).rejects.toThrow(
        new RegExp(`Unsupported PostCSS config syntax in.*custom-root`),
      )
    } finally {
      process.chdir(prevCwd)
    }
  })

  it('H1-preflight: executes side-effectful PostCSS config with template-like comment exactly once in Rsbuild initConfigs', async () => {
    const dir = makeTempDir('sb-next-postcss-once-')
    writeFileSync(join(dir, 'package.json'), '{"name":"postcss-once"}\n')
    writeFileSync(join(dir, 'next.config.mjs'), 'export default {}\n')
    setupNodeModules(dir)

    const guardKey = `__sbPostcssOnce_${Date.now()}`
    writeFileSync(
      join(dir, 'postcss.config.mjs'),
      `/* \${ROOT} */
if (globalThis[${JSON.stringify(guardKey)}]) {
  throw new Error('duplicate PostCSS config execution')
}
globalThis[${JSON.stringify(guardKey)}] = true
export default { plugins: {} }
`,
    )
    const entry = join(dir, 'index.ts')
    writeFileSync(entry, 'export const ok = true\n')

    const prevCwd = process.cwd()
    process.chdir(dir)
    try {
      const frameworkConfig = await rsbuildFinal(
        {
          root: dir,
          source: { entry: { index: entry } },
        },
        makePresetOptions({ configType: 'PRODUCTION' }),
      )
      const rsbuild = await createRsbuild({
        cwd: dir,
        rsbuildConfig: frameworkConfig as any,
      })

      await expect(rsbuild.initConfigs()).resolves.toBeDefined()
      expect((globalThis as Record<string, unknown>)[guardKey]).toBe(true)
    } finally {
      delete (globalThis as Record<string, unknown>)[guardKey]
      process.chdir(prevCwd)
    }
  })

  it('H1-preflight: does not false-reject valid dynamic/reassigned/spread/aliased PostCSS configs in Rsbuild initConfigs', async () => {
    const validConfigs: Array<{ file: string; source: string }> = [
      {
        file: 'postcss.config.mjs',
        source: `export default (ctx) => ({ plugins: ['tailwindcss'].filter(() => Boolean(ctx.file)) })\n`,
      },
      {
        file: 'postcss.config.mjs',
        source: `let plugins = ['tailwindcss']\nplugins = {}\nexport default { plugins }\n`,
      },
      {
        file: 'postcss.config.mjs',
        source: `export default { plugins: ['tailwindcss'], ...{ plugins: {} } }\n`,
      },
      {
        file: 'postcss.config.cjs',
        source: `module.exports = { plugins: {} }\nexports.plugins = ['tailwindcss']\n`,
      },
      {
        file: 'postcss.config.mjs',
        source: `const c = { plugins: ['tailwindcss'] }\nconst a = c\na.plugins = {}\nexport default c\n`,
      },
      {
        file: 'postcss.config.mjs',
        source: `export default { get ['plugins']() { return {} } }\n`,
      },
    ]

    for (const { file, source } of validConfigs) {
      const dir = makeTempDir('sb-next-postcss-sound-')
      writeFileSync(join(dir, 'package.json'), '{"name":"postcss-sound"}\n')
      writeFileSync(join(dir, 'next.config.mjs'), 'export default {}\n')
      writeFileSync(join(dir, file), source)
      setupNodeModules(dir)
      const entry = join(dir, 'index.ts')
      writeFileSync(entry, 'export const ok = true\n')

      const prevCwd = process.cwd()
      process.chdir(dir)
      try {
        const frameworkConfig = await rsbuildFinal(
          {
            root: dir,
            source: { entry: { index: entry } },
          },
          makePresetOptions({ configType: 'PRODUCTION' }),
        )
        const rsbuild = await createRsbuild({
          cwd: dir,
          rsbuildConfig: frameworkConfig as any,
        })
        await expect(rsbuild.initConfigs()).resolves.toBeDefined()
      } finally {
        process.chdir(prevCwd)
      }
    }
  })

  it('M2: resolves relative nextConfigPath against cwd in a two-root monorepo layout', async () => {
    const workspace = makeTempDir('sb-next-monorepo-')
    writeFileSync(
      join(workspace, 'pnpm-workspace.yaml'),
      'packages:\n  - apps/*\n  - packages/*\n',
    )
    const webDir = join(workspace, 'apps/web')
    const sbHostDir = join(workspace, 'packages/storybook-host')
    mkdirSync(webDir, { recursive: true })
    mkdirSync(sbHostDir, { recursive: true })

    writeFileSync(join(webDir, 'package.json'), '{"name":"web"}\n')
    writeFileSync(
      join(webDir, 'next.config.mjs'),
      `export default { env: { NEXT_PUBLIC_APP_NAME: 'monorepo-web' } }\n`,
    )
    setupNodeModules(webDir)

    writeFileSync(join(sbHostDir, 'package.json'), '{"name":"sb-host"}\n')
    setupNodeModules(sbHostDir)
    const entry = join(sbHostDir, 'index.ts')
    writeFileSync(
      entry,
      `export const appName = process.env.NEXT_PUBLIC_APP_NAME\n`,
    )

    const builtJs = await buildFixture({
      cwd: sbHostDir,
      entryFile: entry,
      distDir: join(sbHostDir, 'dist'),
      frameworkOptions: {
        nextConfigPath: '../../apps/web/next.config.mjs',
      },
    })

    expect(builtJs).toContain('"monorepo-web"')
  })
})
