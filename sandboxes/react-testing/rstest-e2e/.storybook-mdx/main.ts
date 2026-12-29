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
  stories: ['../stories/mdx-live.stories.tsx'],
  addons: ['@storybook/addon-docs'],
  framework: {
    name: getAbsolutePath('storybook-react-rsbuild'),
    options: {},
  },
}

export default config
