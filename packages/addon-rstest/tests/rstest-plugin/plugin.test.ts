import type { EnvironmentConfig, RsbuildPluginAPI } from '@rsbuild/core'
import { mergeRsbuildConfig } from '@rsbuild/core'
import type { RstestConfig } from '@rstest/core'
import { fileURLToPath } from 'node:url'
import { resolve } from 'pathe'
import { describe, expect, it } from 'rstack/test'
import { storybookTest } from '../../src/rstest-plugin'

const sandboxConfigDir = resolve(
  fileURLToPath(import.meta.url),
  '../../../../../sandboxes/react-testing/rstest-e2e/.storybook-scenarios',
)

describe('storybookTest plugin hooks', () => {
  it('preserves explicit browser.screenshotFailures values and isolates storybookScript to Node globalSetup define', async () => {
    const plugins = await storybookTest({
      configDir: sandboxConfigDir,
      storybookUrl: 'http://localhost:6099',
      storybookScript: 'node start-storybook.mjs',
    })

    const mainPlugin = plugins.find(
      (plugin) => plugin.name === 'storybook:rstest-plugin',
    )
    expect(mainPlugin).toBeDefined()

    const modifyRstestCallbacks: Array<
      (config: RstestConfig) => Partial<RstestConfig>
    > = []
    const modifyEnvCallbacks: Array<
      (
        config: EnvironmentConfig,
        utils: { mergeEnvironmentConfig: typeof mergeRsbuildConfig },
      ) => EnvironmentConfig
    > = []

    const fakeApi = {
      useExposed: (id: string) =>
        id === 'rstest'
          ? {
              modifyRstestConfig: (
                cb: (config: RstestConfig) => Partial<RstestConfig>,
              ) => {
                modifyRstestCallbacks.push(cb)
              },
              getRstestConfig: () => ({ browser: { enabled: true } }),
            }
          : undefined,
      modifyEnvironmentConfig: (
        arg:
          | ((
              config: EnvironmentConfig,
              utils: { mergeEnvironmentConfig: typeof mergeRsbuildConfig },
            ) => EnvironmentConfig)
          | {
              handler: (
                config: EnvironmentConfig,
                utils: { mergeEnvironmentConfig: typeof mergeRsbuildConfig },
              ) => EnvironmentConfig
            },
      ) => {
        modifyEnvCallbacks.push(typeof arg === 'function' ? arg : arg.handler)
      },
      modifyRspackConfig: () => {},
      transform: () => {},
      modifyHTML: () => {},
      onBeforeStartDevServer: () => {},
    } as unknown as RsbuildPluginAPI

    await mainPlugin!.setup(fakeApi)
    expect(modifyRstestCallbacks).toHaveLength(1)

    for (const screenshotFailures of [true, false, { clean: false }] as const) {
      const patch = modifyRstestCallbacks[0]({
        browser: {
          enabled: true,
          provider: 'playwright',
          screenshotFailures,
        },
      })
      expect(patch.browser).toBeUndefined()
      expect(patch.env).not.toHaveProperty('__STORYBOOK_SCRIPT__')
      expect(patch.env).toMatchObject({
        __STORYBOOK_URL__: 'http://localhost:6099',
      })
      const globalSetupEntries = patch.globalSetup as string[]
      expect(globalSetupEntries).toHaveLength(1)
      expect(
        globalSetupEntries[0].startsWith('data:text/javascript;base64,'),
      ).toBe(true)
      const decodedWrapper = Buffer.from(
        globalSetupEntries[0].slice('data:text/javascript;base64,'.length),
        'base64',
      ).toString('utf8')
      expect(decodedWrapper).toContain('createStorybookGlobalSetup')
      expect(decodedWrapper).toContain('global-setup')
      expect(decodedWrapper).toContain(
        '"storybookScript":"node start-storybook.mjs"',
      )
      expect(decodedWrapper).toContain('"storybookUrl":"http://localhost:6099"')
    }

    const applyEnvCallbacks = (initial: EnvironmentConfig): EnvironmentConfig =>
      modifyEnvCallbacks.reduce(
        (acc, cb) => cb(acc, { mergeEnvironmentConfig: mergeRsbuildConfig }),
        initial,
      )

    const nodeEnv = applyEnvCallbacks({ output: { target: 'node' } })
    expect(nodeEnv.source?.define).toBeUndefined()

    const webEnv = applyEnvCallbacks({ output: { target: 'web' } })
    expect(webEnv.source?.define).not.toHaveProperty('__STORYBOOK_SCRIPT__')
    expect(webEnv.source?.define).toMatchObject({
      __STORYBOOK_URL__: JSON.stringify('http://localhost:6099'),
    })
  })
})
