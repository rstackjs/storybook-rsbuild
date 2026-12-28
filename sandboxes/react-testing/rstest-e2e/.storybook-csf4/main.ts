import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { StorybookConfig } from 'storybook-react-rsbuild'

const getAbsolutePath = (value: string): string =>
  path.resolve(
    fileURLToPath(
      new URL(import.meta.resolve(`${value}/package.json`, import.meta.url)),
    ),
    '..',
  )

const config: StorybookConfig = {
  stories: ['../stories/csf4.stories.tsx'],
  addons: [],
  framework: {
    name: getAbsolutePath('storybook-react-rsbuild'),
    options: {},
  },
  features: {
    experimentalTestSyntax: true,
  },
}

export default config
