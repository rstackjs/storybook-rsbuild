import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'rstack/test'

const PACKAGE_DIR = resolve(__dirname, '..')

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

describe('next-swc-loader (standalone via next/dist/build/swc)', () => {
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
          refresh: opts.jsc.transform.react.refresh,
          syntax: opts.jsc.parser.syntax,
          tsx: opts.jsc.parser.tsx,
          jsx: opts.jsc.parser.jsx,
          moduleType: opts.module && opts.module.type,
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

  it('skips plain node_modules files while transpiling transpilePackages, Next.js internals, and force-transpile patterns', async () => {
    const dir = makeProjectWithMockSwc('exclude')

    // Plain node_modules file without force-transpile keywords is skipped
    const plainSrc = Buffer.from('export const plain = 1\n')
    const skipped = await runLoader(
      {
        resourcePath: join(dir, 'node_modules/some-lib/index.js'),
        getOptions: () => ({ rootDir: dir, transpilePackages: ['acme-ui'] }),
      },
      plainSrc,
    )
    expect(skipped.code).toBe(plainSrc)

    // Package listed in transpilePackages is transpiled
    const transpiled = await runLoader(
      {
        resourcePath: join(dir, 'node_modules/acme-ui/src/Button.tsx'),
        mode: 'development',
        getOptions: () => ({
          rootDir: dir,
          transpilePackages: ['acme-ui'],
          hasReactRefresh: true,
        }),
      },
      Buffer.from('export const Button = () => <button />'),
    )
    const parsedTranspiled = JSON.parse(String(transpiled.code))
    expect(parsedTranspiled.tag).toBe('exclude')
    expect(parsedTranspiled.syntax).toBe('typescript')
    expect(parsedTranspiled.tsx).toBe(true)

    // node_modules file importing next/font triggers force transpile
    const forceFont = await runLoader(
      {
        resourcePath: join(dir, 'node_modules/other-lib/font.js'),
        mode: 'production',
        getOptions: () => ({ rootDir: dir, transpilePackages: [] }),
      },
      Buffer.from("import { Inter } from 'next/font/google'\n"),
    )
    expect(JSON.parse(String(forceFont.code)).tag).toBe('exclude')

    // Next.js client internals are always transpiled and output CommonJS
    const nextClient = await runLoader(
      {
        resourcePath: join(dir, 'node_modules/next/dist/client/link.js'),
        mode: 'production',
        getOptions: () => ({ rootDir: dir, transpilePackages: [] }),
      },
      Buffer.from('export default function Link() {}'),
    )
    const parsedNextClient = JSON.parse(String(nextClient.code))
    expect(parsedNextClient.tag).toBe('exclude')
    expect(parsedNextClient.moduleType).toBe('commonjs')
  })

  it('resolves next/dist/build/swc from options.rootDir and forwards Next.js compiler options', async () => {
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
      autoModularizeImports: { packages: ['lucide-react'] },
      modularizeImports: { lodash: { transform: 'lodash/{{member}}' } },
      fontLoaders: {
        fontLoaders: ['next/font/local', 'next/font/google'],
        relativeFilePathFromRoot: join('src', 'Component.tsx'),
      },
    })
    expect(parsed.serverComponents).toBeUndefined()
    expect(map).toEqual({
      version: 3,
      sources: [filePath],
      mappings: '',
    })
  })

  it('falls back to this.rootContext when options.rootDir is absent', async () => {
    const dir = makeProjectWithMockSwc('rootContext')
    const { code } = await runLoader(
      {
        rootContext: dir,
        resourcePath: join(dir, 'entry.ts'),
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
  })

  it('compiles real TSX with next/font, styled-jsx, styled-components, and optimizePackageImports via next@16 SWC bindings', async () => {
    const { code } = await runLoader(
      {
        resourcePath: join(PACKAGE_DIR, 'src/Demo.tsx'),
        mode: 'development',
        getOptions: () => ({
          rootDir: PACKAGE_DIR,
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
            <Box className={inter.className}>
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
    // optimizePackageImports rewritten to __barrel_optimize__ matchResource
    expect(js).toContain('__barrel_optimize__')
    // styled-jsx compiled to _JSXStyle import
    expect(js).toContain('styled-jsx/style')
    // styled-components displayName injected
    expect(js).toContain('displayName')
    // TypeScript annotations stripped
    expect(js).not.toContain(': { label: string }')
  })
})
