import { describe, expect, it } from 'rstack/test'
import { defineMain, type StorybookConfig } from '../src/node/index'
import type { FrameworkOptions } from '../src/types'

const frameworkOptions = [
  {},
  { strictMode: true, builder: {} },
  {
    modulesToTranspile: ['nativewind'],
    pluginOptions: { jsxImportSource: 'nativewind' },
    strictMode: false,
  },
] satisfies FrameworkOptions[]

const mainConfig = defineMain({
  stories: ['../src/**/*.stories.tsx'],
  framework: {
    name: 'storybook-react-native-web-rsbuild',
    options: { strictMode: true },
  },
  typescript: {
    reactDocgen: 'react-docgen-typescript',
    reactDocgenTypescriptOptions: {
      shouldExtractLiteralValuesFromEnum: true,
    },
  },
}) satisfies StorybookConfig

describe('framework-react-native-web types', () => {
  it('re-exports StorybookConfig from node and inherits React options', () => {
    expect(frameworkOptions).toHaveLength(3)
    expect(mainConfig.typescript?.reactDocgen).toBe('react-docgen-typescript')
  })
})
