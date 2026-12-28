import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'rstack/test'

const PACKAGE_DIR = resolve(__dirname, '..')
const REAL_NEXT_SWC_OPTIONS = require.resolve('next/dist/build/swc/options', {
  paths: [PACKAGE_DIR],
})

const nextSwcLoader: {
  (this: any, source: Buffer | string, inputSourceMap?: unknown): void
  raw?: unknown
  pitch?: unknown
} = require('../loaders/next-swc-loader.cjs')

function runLoader(
  ctx: Record<string, unknown>,
  source: Buffer | string,
  inputSourceMap?: unknown,
): Promise<{ code: unknown; map: unknown }> {
  return new Promise((resolvePromise, rejectPromise) => {
    const loaderContext = {
      ...ctx,
      async() {
        return (err: Error | null, code?: unknown, map?: unknown) => {
          if (err) {
            rejectPromise(err)
          } else {
            resolvePromise({ code, map })
          }
        }
      },
    }
    nextSwcLoader.call(loaderContext, source, inputSourceMap)
  })
}

describe('next-swc-loader (via next/dist/build/swc + next/dist/build/swc/options)', () => {
  const tempDirs: string[] = []

  const makeProjectWithMockSwc = (tag: string) => {
    const dir = mkdtempSync(join(tmpdir(), `sb-next-swc-${tag}-`))
    tempDirs.push(dir)
    writeFileSync(join(dir, 'package.json'), `{"name":"proj-${tag}"}\n`)
    const swcDir = join(dir, 'node_modules/next/dist/build/swc')
    mkdirSync(swcDir, { recursive: true })
    writeFileSync(
      join(dir, 'node_modules/next/package.json'),
      `{"name":"next","version":"16.4.6"}\n`,
    )
    // Delegate `options.js` to the real installed `next/dist/build/swc/options`
    // so tests validate the actual Next.js options builder shape.
    writeFileSync(
      join(swcDir, 'options.js'),
      `module.exports = require(${JSON.stringify(REAL_NEXT_SWC_OPTIONS)})\n`,
    )
    writeFileSync(
      join(swcDir, 'index.js'),
      `let bindingsLoaded = 0
      exports.loadBindings = async () => { bindingsLoaded += 1 }
      exports.transform = async (src, opts) => ({
        code: JSON.stringify({
          tag: ${JSON.stringify(tag)},
          bindingsLoaded,
          isBuffer: Buffer.isBuffer(src),
          source: String(src),
          filename: opts.filename,
          development: opts.isDevelopment,
          reactDev: opts.jsc.transform.react.development,
          refresh: opts.jsc.transform.react.refresh,
          nodeEnvDefine: opts.jsc.transform.optimizer?.globals?.envs?.NODE_ENV,
          envBugfixes: opts.env?.bugfixes,
          syntax: opts.jsc.parser.syntax,
          tsx: opts.jsc.parser.tsx,
          jsx: opts.jsc.parser.jsx,
          styledComponents: opts.styledComponents,
          emotion: opts.emotion,
          autoModularizeImports: opts.autoModularizeImports,
          modularizeImports: opts.modularizeImports,
          fontLoaders: opts.fontLoaders,
          serverComponents: opts.serverComponents,
        }),
        map: JSON.stringify({ version: 3, sources: [opts.filename], mappings: '' }),
      })\n`,
    )
    return dir
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true })
    }
  })

  it('exports raw = true and leaves pitch undefined', () => {
    expect(nextSwcLoader.raw).toBe(true)
    expect(nextSwcLoader.pitch).toBeUndefined()
  })

  it('passes through .d.ts files without invoking next-swc', async () => {
    const src = Buffer.from('export declare const x: number\n')
    const { code } = await runLoader(
      {
        resourcePath: '/app/types.d.ts',
        getOptions: () => ({ rootDir: '/nonexistent' }),
      },
      src,
    )
    expect(code).toBe(src)
  })

  it('compiles node_modules TSX passed through by Rsbuild source.include without a redundant second exclusion', async () => {
    const dir = makeProjectWithMockSwc('sourceInclude')
    const { code } = await runLoader(
      {
        resourcePath: join(dir, 'node_modules/app-ui/button.tsx'),
        mode: 'development',
        getOptions: () => ({
          rootDir: dir,
          hasReactRefresh: false,
          supportedBrowsers: ['chrome 120'],
        }),
      },
      Buffer.from(
        'export const Button = ({ n }: { n: number }) => <button>{n}</button>',
      ),
    )
    const parsed = JSON.parse(String(code))
    expect(parsed.tag).toBe('sourceInclude')
    expect(parsed.syntax).toBe('typescript')
    expect(parsed.tsx).toBe(true)
    expect(parsed.envBugfixes).toBe(true)
  })

  it('preserves developmentModeForBuild without hardcoding NODE_ENV or enabling Fast Refresh', async () => {
    const dir = makeProjectWithMockSwc('devForBuild')

    const withDevForBuild = await runLoader(
      {
        resourcePath: join(dir, 'src/Probe.tsx'),
        mode: 'production',
        getOptions: () => ({
          rootDir: dir,
          developmentModeForBuild: true,
          hasReactRefresh: false,
          supportedBrowsers: ['chrome 120'],
        }),
      },
      Buffer.from('export const env = process.env.NODE_ENV'),
    )
    const parsedOn = JSON.parse(String(withDevForBuild.code))
    expect(parsedOn.development).toBe(true)
    expect(parsedOn.reactDev).toBe(true)
    expect(parsedOn.refresh).toBe(false)
    expect(parsedOn.nodeEnvDefine).toBeUndefined()
    expect(parsedOn.envBugfixes).toBe(true)

    const withBabelRemoveBugfixes = await runLoader(
      {
        resourcePath: join(dir, 'src/Probe.tsx'),
        mode: 'production',
        getOptions: () => ({
          rootDir: dir,
          developmentModeForBuild: false,
          babelRemoveBugfixes: true,
          hasReactRefresh: false,
          supportedBrowsers: ['chrome 120'],
        }),
      },
      Buffer.from('export const env = process.env.NODE_ENV'),
    )
    const parsedOff = JSON.parse(String(withBabelRemoveBugfixes.code))
    expect(parsedOff.development).toBe(false)
    expect(parsedOff.reactDev).toBe(false)
    expect(parsedOff.refresh).toBe(false)
    expect(parsedOff.nodeEnvDefine).toBeUndefined()
    expect(parsedOff.envBugfixes).toBeUndefined()
  })

  it('resolves next/dist/build/swc from options.rootDir, forwards compiler options, and disables incomplete autoModularizeImports', async () => {
    const dir = makeProjectWithMockSwc('rootDir')
    const filePath = join(dir, 'src/Component.tsx')
    const { code, map } = await runLoader(
      {
        resourcePath: filePath,
        mode: 'development',
        sourceMap: true,
        getOptions: () => ({
          rootDir: dir,
          hasReactRefresh: true,
          nextConfig: {
            compiler: {
              styledComponents: true,
              emotion: { autoLabel: 'always' },
            },
            experimental: {
              optimizePackageImports: ['lucide-react'],
            },
            modularizeImports: {
              lodash: {
                transform: 'lodash/{{member}}',
              },
            },
          },
        }),
      },
      Buffer.from('export const x: number = 1'),
    )

    const parsed = JSON.parse(String(code))
    expect(parsed).toMatchObject({
      tag: 'rootDir',
      bindingsLoaded: 1,
      isBuffer: true,
      filename: filePath,
      development: true,
      refresh: true,
      syntax: 'typescript',
      tsx: true,
      styledComponents: { displayName: true },
      emotion: { enabled: true, autoLabel: true },
      modularizeImports: { lodash: { transform: 'lodash/{{member}}' } },
      fontLoaders: {
        fontLoaders: ['next/font/local', 'next/font/google'],
        relativeFilePathFromRoot: join('src', 'Component.tsx'),
      },
    })
    expect(parsed.autoModularizeImports).toBeUndefined()
    expect(parsed.serverComponents).toBeUndefined()
    expect(map).toEqual({
      version: 3,
      sources: [filePath],
      mappings: '',
    })
  })

  it('handles .ts, .mts, and .cts files without JSX parsing and falls back to this.rootContext', async () => {
    const dir = makeProjectWithMockSwc('rootContext')
    for (const file of ['entry.ts', 'entry.mts', 'entry.cts']) {
      const { code } = await runLoader(
        {
          rootContext: dir,
          resourcePath: join(dir, file),
          mode: 'production',
          getOptions: () => ({}),
        },
        Buffer.from('export const y: string = "ok"'),
      )
      const parsed = JSON.parse(String(code))
      expect(parsed.tag).toBe('rootContext')
      expect(parsed.syntax).toBe('typescript')
      expect(parsed.tsx).toBe(false)
      expect(parsed.development).toBe(false)
    }
  })

  it('compiles real TSX with next/font, styled-jsx, and styled-components while leaving NODE_ENV for DefinePlugin and avoiding __barrel_optimize__', async () => {
    const { code } = await runLoader(
      {
        resourcePath: join(PACKAGE_DIR, 'src/Demo.tsx'),
        mode: 'production',
        getOptions: () => ({
          rootDir: PACKAGE_DIR,
          developmentModeForBuild: true,
          hasReactRefresh: false,
          supportedBrowsers: ['chrome 120'],
          nextConfig: {
            compiler: {
              styledComponents: true,
            },
            experimental: {
              optimizePackageImports: ['lucide-react'],
            },
          },
        }),
      },
      Buffer.from(`
        import { Inter } from 'next/font/google'
        import { Heart } from 'lucide-react'
        import styled from 'styled-components'
        const inter = Inter({ subsets: ['latin'] })
        const Box = styled.div\`color: red;\`
        export function Demo({ label }: { label: string }) {
          return (
            <Box className={inter.className} data-env={process.env.NODE_ENV}>
              <Heart />
              <span>{label}</span>
              <style jsx>{\`span { color: blue; }\`}</style>
            </Box>
          )
        }
      `),
    )

    const js = String(code)
    // next/font rewritten to synthetic target.css import
    expect(js).toContain('next/font/google/target.css?')
    // optimizePackageImports does NOT emit incomplete __barrel_optimize__ rewrite
    expect(js).not.toContain('__barrel_optimize__')
    // process.env.NODE_ENV stays intact for Rspack DefinePlugin
    expect(js).toContain('process.env.NODE_ENV')
    // styled-jsx compiled to _JSXStyle import
    expect(js).toContain('styled-jsx/style')
    // styled-components displayName injected
    expect(js).toContain('displayName')
    // TypeScript annotations stripped
    expect(js).not.toContain(': { label: string }')
  })
})
