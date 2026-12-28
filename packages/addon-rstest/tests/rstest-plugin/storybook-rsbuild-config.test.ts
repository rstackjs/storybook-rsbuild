import type { RsbuildConfig, RsbuildPlugin } from '@rsbuild/core'
import { describe, expect, it, rs } from 'rstack/test'
import {
  filterStorybookPlugins,
  flattenRsbuildPlugins,
  sanitizeStorybookRsbuildConfig,
  wrapForwardedPlugins,
} from '../../src/rstest-plugin/storybook-rsbuild-config'

const createPlugin = (name: string, setup = rs.fn()): RsbuildPlugin => ({
  name,
  setup,
})

describe('storybook-rsbuild-config helpers', () => {
  it('flattens nested and async plugin lists while skipping falsy entries', async () => {
    const a = createPlugin('plugin-a')
    const b = createPlugin('plugin-b')
    const c = createPlugin('plugin-c')

    const flattened = await flattenRsbuildPlugins([
      a,
      false,
      null,
      undefined,
      Promise.resolve(b),
      Promise.resolve([c, undefined]),
    ])

    expect(flattened.map((p) => p.name)).toEqual([
      'plugin-a',
      'plugin-b',
      'plugin-c',
    ])
  })

  it('filters docgen plugins always and mdx plugin only when disableAddonDocs is true', () => {
    const plugins = [
      createPlugin('rsbuild:react'),
      createPlugin('storybook:react-docgen-typescript'),
      createPlugin('storybook:vue-docgen'),
      createPlugin('storybook:vue-component-meta'),
      createPlugin('storybook:mdx-plugin'),
      createPlugin('rsbuild:react'),
    ]

    expect(filterStorybookPlugins(plugins, true).map((p) => p.name)).toEqual([
      'rsbuild:react',
    ])

    expect(filterStorybookPlugins(plugins, false).map((p) => p.name)).toEqual([
      'rsbuild:react',
      'storybook:mdx-plugin',
    ])
  })

  it('skips forwarded plugin setup when user already registered the same plugin name in Rstest', async () => {
    const reactSetup = rs.fn()
    const sassSetup = rs.fn()
    const userReactPlugin = createPlugin('rsbuild:react')

    const forwarded = wrapForwardedPlugins([
      createPlugin('rsbuild:react', reactSetup),
      createPlugin('rsbuild:sass', sassSetup),
    ])

    const api = {
      useExposed: () => ({
        // Simulate Rstest cloning plugin config objects while keeping setup function references intact.
        getRstestConfig: () => ({
          plugins: [
            { ...userReactPlugin },
            ...forwarded.map((plugin) => ({ ...plugin })),
          ],
        }),
      }),
    }

    for (const plugin of forwarded) {
      await plugin.setup(api as never)
    }

    expect(reactSetup).not.toHaveBeenCalled()
    expect(sassSetup).toHaveBeenCalledTimes(1)
  })

  it('strips Rstest-incompatible fields while keeping aliases, defines, and custom tools', () => {
    const raw: RsbuildConfig = {
      plugins: [createPlugin('rsbuild:react')],
      environments: { web: {} },
      html: { template: './index.html' },
      server: { port: 3000 },
      dev: { assetPrefix: '/' },
      resolve: { alias: { '@app': '/src' } },
      source: {
        entry: { index: './src/index.tsx' },
        define: { __APP_FLAG__: 'true' },
      },
      output: {
        distPath: { root: 'build' },
        filename: { js: '[name].js' },
        cleanDistPath: true,
        externals: { react: 'React' },
        assetPrefix: '/cdn/',
        target: 'web',
        cssModules: { auto: true },
      },
      tools: {
        htmlPlugin: false,
        swc: { jsc: { target: 'es2022' } },
      },
    }

    const sanitized = sanitizeStorybookRsbuildConfig(raw)

    expect(sanitized.plugins).toBeUndefined()
    expect(sanitized.environments).toBeUndefined()
    expect(sanitized.html).toBeUndefined()
    expect(sanitized.server).toBeUndefined()
    expect(sanitized.dev).toBeUndefined()
    expect(sanitized.source?.entry).toBeUndefined()
    expect(sanitized.source?.define).toEqual({ __APP_FLAG__: 'true' })
    expect(sanitized.resolve).toEqual({ alias: { '@app': '/src' } })
    expect(sanitized.output).toEqual({ cssModules: { auto: true } })
    expect(sanitized.tools?.htmlPlugin).toBeUndefined()
    expect(sanitized.tools?.swc).toEqual({ jsc: { target: 'es2022' } })
  })
})
