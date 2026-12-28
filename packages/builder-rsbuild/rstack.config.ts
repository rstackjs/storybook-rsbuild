import { define } from 'rstack'
import { createRslibConfig } from 'storybook-rsbuild-scripts/create-rslib-config'
import { sharedConfigWithSetup } from '../../rstack.shared.ts'
import buildConfig from './build-config.ts'

define.extends([sharedConfigWithSetup])

define.lib(
  createRslibConfig(import.meta.dirname, buildConfig, {
    // Baked at build time by `pnpm build:test` to disable HMR/lazyCompilation for e2e; normal `build`/`dev` strips it.
    define:
      process.env.SB_RSBUILD_TEST_MINIMAL_DEV === 'true'
        ? {
            'process.env.SB_RSBUILD_TEST_MINIMAL_DEV': JSON.stringify('true'),
          }
        : {},
    disableUrlParsingFor: /builder-rsbuild[\\/]compiled/,
  }),
)
