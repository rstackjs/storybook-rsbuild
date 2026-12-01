import { mergeRsbuildConfig } from '@rsbuild/core'
import { pluginSass } from '@rsbuild/plugin-sass'
import { pluginSvgr } from '@rsbuild/plugin-svgr'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { StorybookConfig } from 'storybook-nextjs-rsbuild'

const getAbsolutePath = (value: string): any => {
  return path.resolve(
    fileURLToPath(
      new URL(import.meta.resolve(`${value}/package.json`, import.meta.url)),
    ),
    '..',
  )
}

const config: StorybookConfig = {
  stories: ['../src/**/*.mdx', '../src/**/*.stories.@(js|jsx|mjs|ts|tsx)'],
  addons: ['@storybook/addon-docs'],
  framework: {
    name: getAbsolutePath('storybook-nextjs-rsbuild'),
    options: {},
  },
  staticDirs: ['../public'],
  rsbuildFinal: (config) =>
    mergeRsbuildConfig(config, {
      // Re-enable HMR explicitly for this sandbox so CI's `pnpm build:test`
      // (`SB_RSBUILD_TEST_MINIMAL_DEV=true`, which defaults `dev.hmr: false`)
      // still exercises React Fast Refresh in `e2e/tests/nextjs.spec.ts`.
      dev: {
        hmr: true,
      },
      plugins: [
        pluginSass(),
        pluginSvgr({
          svgrOptions: {
            exportType: 'default',
          },
        }),
      ],
      resolve: {
        alias: {
          '@user-alias/probe': fileURLToPath(
            new URL('../src/stories/user-alias-target.ts', import.meta.url),
          ),
        },
      },
      source: {
        define: {
          __USER_DEFINE__: JSON.stringify('user-define-value'),
        },
      },
      tools: {
        rspack: {
          resolve: {
            fallback: {
              'sandbox-fake-native': false,
            },
          },
        },
      },
    }),
}

export default config
