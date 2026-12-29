import { define } from 'rstack'
import { createRslibConfig } from 'storybook-rsbuild-scripts/create-rslib-config'
import { sharedConfigWithSetup } from '../../rstack.shared.ts'
import buildConfig from './build-config.ts'
import { PROJECT_ANNOTATIONS_VIRTUAL_ID } from './src/constants.ts'

define.extends([sharedConfigWithSetup])

define.lib(
  createRslibConfig(import.meta.dirname, buildConfig, {
    externals: [PROJECT_ANNOTATIONS_VIRTUAL_ID],
  }),
)
