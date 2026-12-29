import type { RsbuildConfig, RsbuildPlugin, Rspack } from '@rsbuild/core'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'pathe'
import { afterEach, describe, expect, it, rs } from 'rstack/test'
import type { Options } from 'storybook/internal/types'
import {
  applyWebpackPresetConfig,
  filterStorybookPlugins,
  flattenRsbuildPlugins,
  loadStorybookRsbuildConfig,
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

  it('merges only rules, aliases, and plugins from Storybook webpack preset without touching entry or output', () => {
    const mdxRule: Rspack.RuleSetRule = {
      test: /\.mdx$/,
      use: [{ loader: '@storybook/addon-docs/mdx-loader' }],
    }
    const csfPlugin: Rspack.RspackPluginInstance = {
      apply() {},
    }
    const rspackConfig: Rspack.Configuration = {
      entry: { main: './test-entry.ts' },
      output: { filename: '[name].js' },
      resolve: {
        alias: {
          react: '/user/react',
        },
      },
    }
    const addRules = rs.fn()
    const appendPlugins = rs.fn()

    applyWebpackPresetConfig(
      rspackConfig,
      {
        entry: { storybook: './should-be-ignored.js' },
        output: { path: '/ignored' },
        module: { rules: [mdxRule, false] },
        resolve: {
          alias: {
            react: '/preset/react',
            '@mdx-js/react': '/preset/@mdx-js/react',
          },
        },
        plugins: [csfPlugin, undefined],
      },
      { addRules, appendPlugins },
    )

    expect(addRules).toHaveBeenCalledWith([mdxRule])
    expect(appendPlugins).toHaveBeenCalledWith([csfPlugin])
    expect(rspackConfig.resolve?.alias).toEqual({
      react: '/user/react',
      '@mdx-js/react': '/preset/@mdx-js/react',
    })
    expect(rspackConfig.entry).toEqual({ main: './test-entry.ts' })
    expect(rspackConfig.output).toEqual({ filename: '[name].js' })
  })
})

function createMockStorybookOptions(
  builderOptions: Record<string, unknown> = {},
): Options {
  return {
    presets: {
      apply: async (key: string, value?: unknown) => {
        if (key === 'framework') {
          return {}
        }
        if (key === 'core') {
          return { builder: { options: builderOptions } }
        }
        if (key === 'rsbuildFinal') {
          return value
        }
        return {}
      },
    },
  } as unknown as Options
}

describe('loadStorybookRsbuildConfig', () => {
  const tempDirs: string[] = []

  const createTempDir = async () => {
    const dir = await mkdtemp(join(tmpdir(), 'addon-rstest-rsbuild-config-'))
    tempDirs.push(dir)
    return dir
  }

  const writeRsbuildConfig = (filePath: string, marker: string) =>
    writeFile(
      filePath,
      `export default { source: { define: { __FROM__: ${JSON.stringify(JSON.stringify(marker))} } } }\n`,
    )

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()
      if (dir) {
        await rm(dir, { recursive: true, force: true })
      }
    }
  })

  it('falls back to workingDir for nested configDir auto-discovery and relative rsbuildConfigPath', async () => {
    const workingDir = await createTempDir()
    const projectRoot = join(workingDir, '.config')
    await mkdir(join(projectRoot, 'storybook'), { recursive: true })

    await writeRsbuildConfig(
      join(workingDir, 'rsbuild.config.mjs'),
      'root-auto',
    )
    await writeRsbuildConfig(
      join(workingDir, 'custom.rsbuild.mjs'),
      'root-custom',
    )

    const autoLoaded = await loadStorybookRsbuildConfig({
      storybookOptions: createMockStorybookOptions(),
      projectRoot,
      workingDir,
      disableAddonDocs: true,
    })
    expect(autoLoaded.environmentConfig.source?.define).toEqual({
      __FROM__: '"root-auto"',
    })

    const customLoaded = await loadStorybookRsbuildConfig({
      storybookOptions: createMockStorybookOptions({
        rsbuildConfigPath: './custom.rsbuild.mjs',
      }),
      projectRoot,
      workingDir,
      disableAddonDocs: true,
    })
    expect(customLoaded.environmentConfig.source?.define).toEqual({
      __FROM__: '"root-custom"',
    })

    let missingError: unknown
    try {
      await loadStorybookRsbuildConfig({
        storybookOptions: createMockStorybookOptions({
          rsbuildConfigPath: './missing.rsbuild.mjs',
        }),
        projectRoot,
        workingDir,
        disableAddonDocs: true,
      })
    } catch (error) {
      missingError = error
    }
    expect(missingError).toBeInstanceOf(Error)
    const message = (missingError as Error).message
    expect(message).toContain('missing.rsbuild.mjs')
    expect(message).not.toContain('.config')
  })

  it('prefers sub-package config over root workingDir config in monorepo layouts and preserves absolute rsbuildConfigPath', async () => {
    const workingDir = await createTempDir()
    const projectRoot = join(workingDir, 'packages/app')
    const externalDir = join(workingDir, 'shared')
    await mkdir(join(projectRoot, '.storybook'), { recursive: true })
    await mkdir(externalDir, { recursive: true })

    await writeRsbuildConfig(
      join(workingDir, 'rsbuild.config.mjs'),
      'monorepo-root',
    )
    await writeRsbuildConfig(
      join(workingDir, 'custom.rsbuild.mjs'),
      'monorepo-root-custom',
    )
    await writeRsbuildConfig(
      join(projectRoot, 'rsbuild.config.mjs'),
      'sub-package-auto',
    )
    await writeRsbuildConfig(
      join(projectRoot, 'custom.rsbuild.mjs'),
      'sub-package-custom',
    )
    const absoluteConfigPath = join(externalDir, 'absolute.rsbuild.mjs')
    await writeRsbuildConfig(absoluteConfigPath, 'absolute-path')

    const autoLoaded = await loadStorybookRsbuildConfig({
      storybookOptions: createMockStorybookOptions(),
      projectRoot,
      workingDir,
      disableAddonDocs: true,
    })
    expect(autoLoaded.environmentConfig.source?.define).toEqual({
      __FROM__: '"sub-package-auto"',
    })

    const customLoaded = await loadStorybookRsbuildConfig({
      storybookOptions: createMockStorybookOptions({
        rsbuildConfigPath: './custom.rsbuild.mjs',
      }),
      projectRoot,
      workingDir,
      disableAddonDocs: true,
    })
    expect(customLoaded.environmentConfig.source?.define).toEqual({
      __FROM__: '"sub-package-custom"',
    })

    const absoluteLoaded = await loadStorybookRsbuildConfig({
      storybookOptions: createMockStorybookOptions({
        rsbuildConfigPath: absoluteConfigPath,
      }),
      projectRoot,
      workingDir,
      disableAddonDocs: true,
    })
    expect(absoluteLoaded.environmentConfig.source?.define).toEqual({
      __FROM__: '"absolute-path"',
    })
  })
})
