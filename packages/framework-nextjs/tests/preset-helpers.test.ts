import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'rstack/test'
import {
  buildTranspilePackagePattern,
  hasCustomToolsSwc,
  isNextCompiledDirnameWarning,
  isRuntimeCssUrl,
  makeFontRule,
  NODE_BUILTINS_FALLBACK,
  resolveNextConfigTarget,
  resolveNodeProtocolRequest,
  rulesHandleLess,
  rulesHandleSass,
  TARGET_CSS_RE,
  withRuntimeUrlFilter,
} from '../src/utils/preset-helpers'

describe('resolveNextConfigTarget', () => {
  const tempDirs: string[] = []
  const makeDir = () => {
    const dir = mkdtempSync(join(tmpdir(), 'sb-next-config-target-'))
    tempDirs.push(dir)
    return dir
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true })
    }
  })

  it('defaults to cwd when nextConfigPath is omitted', () => {
    const cwd = makeDir()
    expect(resolveNextConfigTarget(undefined, cwd)).toEqual({
      projectDir: cwd,
      expectedConfigFile: undefined,
    })
  })

  it('resolves relative file and directory paths against project root (cwd)', () => {
    const workspace = makeDir()
    const webApp = join(workspace, 'apps/web')
    mkdirSync(webApp, { recursive: true })
    const cfgFile = join(webApp, 'next.config.mjs')
    writeFileSync(cfgFile, 'export default {}\n')

    expect(
      resolveNextConfigTarget('./apps/web/next.config.mjs', workspace),
    ).toEqual({
      projectDir: webApp,
      expectedConfigFile: cfgFile,
    })
    expect(resolveNextConfigTarget('./apps/web', workspace)).toEqual({
      projectDir: webApp,
      expectedConfigFile: undefined,
    })
    expect(resolveNextConfigTarget(cfgFile, workspace)).toEqual({
      projectDir: webApp,
      expectedConfigFile: cfgFile,
    })
  })

  it('fails fast when an explicit nextConfigPath does not exist', () => {
    const cwd = makeDir()
    expect(() =>
      resolveNextConfigTarget('./missing/next.config.ts', cwd),
    ).toThrow(/does not exist.*project root/)
  })
})

describe('hasCustomToolsSwc', () => {
  it('ignores empty/missing values and a single builder-rsbuild function entry', () => {
    expect(hasCustomToolsSwc(undefined)).toBe(false)
    expect(hasCustomToolsSwc({})).toBe(false)
    expect(hasCustomToolsSwc((cfg: any) => cfg)).toBe(false)
    expect(hasCustomToolsSwc([(cfg: any) => cfg])).toBe(false)
  })

  it('detects non-empty object configs and multiple merged entries', () => {
    expect(
      hasCustomToolsSwc({
        jsc: { transform: { react: { importSource: '@emotion/react' } } },
      }),
    ).toBe(true)
    expect(hasCustomToolsSwc([(cfg: any) => cfg, (cfg: any) => cfg])).toBe(true)
    expect(
      hasCustomToolsSwc([(cfg: any) => cfg, { jsc: { target: 'es2022' } }]),
    ).toBe(true)
  })
})

describe('buildTranspilePackagePattern', () => {
  it('matches standard, scoped, Windows, and pnpm node_modules paths', () => {
    const unscoped = buildTranspilePackagePattern('acme-ui')
    expect(unscoped.test('/app/node_modules/acme-ui/dist/index.js')).toBe(true)
    expect(
      unscoped.test(
        '/app/node_modules/.pnpm/acme-ui@1.0.0/node_modules/acme-ui/index.ts',
      ),
    ).toBe(true)
    expect(unscoped.test('C:\\app\\node_modules\\acme-ui\\index.js')).toBe(true)
    expect(unscoped.test('/app/node_modules/acme-ui-extra/index.js')).toBe(
      false,
    )

    const scoped = buildTranspilePackagePattern('@sandboxes/nextjs-transpiled')
    expect(
      scoped.test(
        '/repo/node_modules/@sandboxes/nextjs-transpiled/src/index.ts',
      ),
    ).toBe(true)
    expect(
      scoped.test(
        'C:\\repo\\node_modules\\@sandboxes\\nextjs-transpiled\\index.ts',
      ),
    ).toBe(true)
    expect(
      scoped.test('/repo/node_modules/@sandboxes/nextjs-transpiled-2/index.ts'),
    ).toBe(false)
  })
})

describe('CSS URL handling', () => {
  it('flags root-absolute and scheme-absolute URLs as runtime URLs', () => {
    for (const u of [
      '/images/logo.svg',
      '/fonts/fonts.css',
      '//cdn/x.css',
      'https://cdn/x.css',
      'http://x/y.woff2',
      'data:image/svg+xml,%3Csvg%3E%3C/svg%3E',
    ]) {
      expect(isRuntimeCssUrl(u)).toBe(true)
    }
    for (const u of ['./a.png', '../b.svg', 'img.png', 'fonts/x.woff2']) {
      expect(isRuntimeCssUrl(u)).toBe(false)
    }
  })

  it('merges passthrough filter while preserving false and composing existing filters', () => {
    expect(withRuntimeUrlFilter(false)).toBe(false)

    const out = withRuntimeUrlFilter({ keepImport: true }) as any
    expect(out.keepImport).toBe(true)
    expect(out.filter('/x.png')).toBe(false)
    expect(out.filter('./x.png')).toBe(true)

    const fromTrue = withRuntimeUrlFilter(true)
    expect(fromTrue).not.toBe(false)
    expect(
      (fromTrue as { filter: (u: string) => boolean }).filter(
        'https://cdn/a.css',
      ),
    ).toBe(false)

    const receivedArgs: unknown[][] = []
    const composed = withRuntimeUrlFilter({
      filter: (url: string, resourcePath: string) => {
        receivedArgs.push([url, resourcePath])
        return !url.includes('skip')
      },
    }) as { filter: (u: string, resourcePath: string) => boolean }

    // Runtime URL short-circuits before calling existing filter
    expect(composed.filter('/runtime.png', '/app/a.css')).toBe(false)
    expect(receivedArgs).toHaveLength(0)

    // Relative URLs delegate to existing filter with full arguments
    expect(composed.filter('./skip.png', '/app/a.css')).toBe(false)
    expect(composed.filter('./keep.png', '/app/a.css')).toBe(true)
    expect(receivedArgs).toEqual([
      ['./skip.png', '/app/a.css'],
      ['./keep.png', '/app/a.css'],
    ])
  })
})

describe('TARGET_CSS_RE and makeFontRule', () => {
  it('matches synthetic next/font target.css without false-positives on user CSS', () => {
    expect(TARGET_CSS_RE.test('node_modules/next/font/google/target.css')).toBe(
      true,
    )
    expect(
      TARGET_CSS_RE.test('node_modules\\next\\font\\local\\target.css'),
    ).toBe(true)
    expect(TARGET_CSS_RE.test('/Users/x/projects/next/src/target.css')).toBe(
      false,
    )
    expect(TARGET_CSS_RE.test('src/app/globals.css')).toBe(false)
  })

  it('creates font rule with projectDir loader option', () => {
    expect(makeFontRule('/loaders/font.cjs', '/my/app')).toEqual({
      test: TARGET_CSS_RE,
      loader: '/loaders/font.cjs',
      options: { projectDir: '/my/app' },
      type: 'javascript/auto',
    })
  })
})

describe('NODE_BUILTINS_FALLBACK & resolveNodeProtocolRequest', () => {
  it('maps every bare Node builtin to false without node:-prefixed keys', () => {
    expect(NODE_BUILTINS_FALLBACK.path).toBe(false)
    expect(NODE_BUILTINS_FALLBACK.fs).toBe(false)
    expect(NODE_BUILTINS_FALLBACK['node:path']).toBeUndefined()
  })

  it('strips node: for bare builtins and routes node:-only builtins to empty module', () => {
    const EMPTY = '/abs/empty-module.cjs'
    expect(resolveNodeProtocolRequest('node:path', EMPTY)).toBe('path')
    expect(resolveNodeProtocolRequest('node:sqlite', EMPTY)).toBe(EMPTY)
    expect(resolveNodeProtocolRequest('node:test', EMPTY)).toBe(EMPTY)
    expect(resolveNodeProtocolRequest('lodash', EMPTY)).toBe('lodash')
  })
})

describe('isNextCompiledDirnameWarning', () => {
  it('matches mocked __dirname warnings only for next/dist/compiled modules', () => {
    expect(
      isNextCompiledDirnameWarning({
        message: '"__dirname" is used and has been mocked.',
        module: {
          resource: '/repo/node_modules/next/dist/compiled/buffer/index.js',
        },
      }),
    ).toBe(true)
    expect(
      isNextCompiledDirnameWarning({
        message: '"__dirname" has been used, it will be mocked.',
        module: {
          resource:
            'C:\\repo\\node_modules\\next\\dist\\compiled\\process\\browser.js',
        },
      }),
    ).toBe(true)
  })

  it('does not suppress warnings from user code or unrelated next/dist/compiled warnings', () => {
    expect(
      isNextCompiledDirnameWarning({
        message: '"__dirname" is used and has been mocked.',
        module: { resource: '/repo/src/utils/foo.ts' },
      }),
    ).toBe(false)
    expect(
      isNextCompiledDirnameWarning({
        message:
          'Critical dependency: the request of a dependency is an expression',
        module: {
          resource: '/repo/node_modules/next/dist/compiled/buffer/index.js',
        },
      }),
    ).toBe(false)
  })
})

describe('rulesHandleSass & rulesHandleLess', () => {
  it('detects Sass and Less rules across shapes and handles edge cases safely', () => {
    expect(rulesHandleSass([{ test: /\.s[ac]ss$/, use: [] }])).toBe(true)
    expect(
      rulesHandleSass([{ oneOf: [{ test: /x/, use: 'sass-loader' }] }]),
    ).toBe(true)
    expect(rulesHandleLess([{ test: /\.less$/, use: [] }])).toBe(true)
    expect(
      rulesHandleLess([{ rules: [{ loader: '/p/less-loader/index.js' }] }]),
    ).toBe(true)
    expect(rulesHandleLess([{ test: /\.s[ac]ss$/, use: 'sass-loader' }])).toBe(
      false,
    )
    expect(rulesHandleSass([{ test: /\.svg$/, use: () => [] }])).toBe(false)
    expect(rulesHandleSass(undefined)).toBe(false)
    expect(rulesHandleLess(null)).toBe(false)
  })
})
