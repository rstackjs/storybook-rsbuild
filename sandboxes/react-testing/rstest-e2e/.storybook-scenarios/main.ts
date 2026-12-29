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
  stories: [
    '../stories/annotations-and-globals.stories.tsx',
    '../stories/cross-import-consumer.stories.tsx',
    '../stories/cross-import-target.stories.tsx',
    '../stories/mdx-import.stories.tsx',
    '../stories/static-and-html.stories.tsx',
    '../stories/viewport.stories.tsx',
    '../stories/tags-and-meta.stories.tsx',
    '../stories/all-excluded.stories.tsx',
  ],
  addons: [],
  framework: {
    name: getAbsolutePath('storybook-react-rsbuild'),
    options: {},
  },
  staticDirs: ['../public', '../../public'],
  previewHead: (head) =>
    `${head}<meta name="rstest-preview-head" content="injected-head" />`,
  previewBody: (body) =>
    `${body}<div id="rstest-preview-body">injected-body</div>`,
}

export default config
