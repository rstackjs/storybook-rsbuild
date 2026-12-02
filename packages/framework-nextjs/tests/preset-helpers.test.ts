import { describe, expect, it } from 'rstack/test'
import {
  BARREL_OPTIMIZE_RE,
  buildAliasLayers,
  buildTranspilePackagePattern,
  filterNextAliases,
  isNextCompiledDirnameWarning,
  isProtectedFrameworkAliasKey,
  isRuntimeCssUrl,
  makeBarrelRule,
  makeFontRule,
  mergeFallback,
  NODE_BUILTINS_FALLBACK,
  resolveNodeProtocolRequest,
  rulesHandleLess,
  rulesHandleSass,
  TARGET_CSS_RE,
  withRuntimeUrlFilter,
} from '../src/utils/preset-helpers'

describe('filterNextAliases', () => {
  it('drops react / react-dom / react-server-dom-webpack aliases', () => {
    const input = {
      react: '/next/dist/compiled/react',
      'react-dom': '/next/dist/compiled/react-dom',
      'react-dom/client': '/next/dist/compiled/react-dom/client',
      'react-server-dom-webpack/client': '/somewhere',
      'next/head': '/next/dist/shared/lib/head',
    }
    expect(filterNextAliases(input)).toEqual({
      'next/head': '/next/dist/shared/lib/head',
    })
  })

  it('drops exact-match ($) react keys while keeping unrelated keys', () => {
    const input = {
      react$: '/preact/compat',
      'react-dom$': '/preact/compat',
      'react/jsx-runtime$': '/preact/jsx-runtime',
      reactish$: '/reactish',
      react$$: '/weird',
      'next/head': false as const,
      'next/custom': ['/a', '/b'],
    }
    expect(filterNextAliases(input)).toEqual({
      reactish$: '/reactish',
      react$$: '/weird',
      'next/head': false,
      'next/custom': ['/a', '/b'],
    })
  })
})

describe('isProtectedFrameworkAliasKey', () => {
  it('protects all Storybook Next.js mocks and styled-jsx keys', () => {
    for (const k of [
      'next/image',
      'next/image$',
      'next/legacy/image',
      'next/legacy/image$',
      'next/headers',
      'next/headers$',
      'next/navigation',
      'next/navigation$',
      'next/router',
      'next/router$',
      'next/cache',
      'next/cache$',
      'next/link',
      'next/link$',
      'styled-jsx',
      'styled-jsx$',
      'styled-jsx/style',
      'styled-jsx/style.js',
      'styled-jsx/css$',
    ]) {
      expect(isProtectedFrameworkAliasKey(k)).toBe(true)
    }
  })

  it('does not protect unrelated or subpath keys outside styled-jsx', () => {
    for (const k of [
      'next/head',
      'next/dynamic',
      'next/imagex',
      'next/navigation/sub',
      'sb-original/next/image',
      'styled-jsxx',
      'react',
    ]) {
      expect(isProtectedFrameworkAliasKey(k)).toBe(false)
    }
  })
})

describe('buildAliasLayers', () => {
  const OVERRIDES = {
    'next/image$': '/mock/next-image',
    'next/navigation$': '/mock/navigation',
    'styled-jsx': '/resolved/styled-jsx',
  }

  it('spreads overrides FIRST and strips react + protected keys from base', () => {
    const base = {
      react: '/base/react',
      'next/image': '/base/image',
      'next/navigation': '/base/nav',
      'styled-jsx$': '/base/styled-jsx',
      'next/head': '/base/head',
    }
    const alias = buildAliasLayers(base, OVERRIDES)
    expect(Object.keys(alias)).toEqual([
      'next/image$',
      'next/navigation$',
      'styled-jsx',
      'next/head',
    ])
    expect(alias).toEqual({
      'next/image$': '/mock/next-image',
      'next/navigation$': '/mock/navigation',
      'styled-jsx': '/resolved/styled-jsx',
      'next/head': '/base/head',
    })
    // Input not mutated
    expect(base.react).toBe('/base/react')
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

describe('TARGET_CSS_RE, makeFontRule, BARREL_OPTIMIZE_RE, makeBarrelRule', () => {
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

  it('anchors barrel optimize matcher to start of matchResource', () => {
    const chain = [{ loader: '/shim.cjs', options: {} }]
    const rule = makeBarrelRule(chain)!
    expect(rule.test).toBe(BARREL_OPTIMIZE_RE)
    expect(rule.test.test('__barrel_optimize__')).toBe(true)
    expect(
      rule.test.test('__barrel_optimize__?names=Button!=!@mui/material'),
    ).toBe(true)
    expect(rule.test.test('/abs/path/__barrel_optimize__.ts')).toBe(false)
    expect(makeBarrelRule(null)).toBeNull()
  })
})

describe('mergeFallback & resolveNodeProtocolRequest', () => {
  it('lets Next.js polyfills override false/undefined while preserving explicit values', () => {
    const out = mergeFallback(
      { stream: false, fs: false, util: false },
      { stream: false, fs: false, util: '/custom/util' },
      { stream: '/poly/stream', util: '/poly/util', buffer: '/poly/buffer' },
    )
    expect(out).toEqual({
      stream: '/poly/stream',
      fs: false,
      util: '/custom/util',
      buffer: '/poly/buffer',
    })
    expect(NODE_BUILTINS_FALLBACK.path).toBe(false)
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
