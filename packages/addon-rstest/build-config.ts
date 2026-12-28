import type { BuildEntries } from 'storybook-rsbuild-scripts/create-rslib-config'

const config: BuildEntries = {
  entries: {
    browser: [
      {
        exportEntries: ['.'],
        entryPoint: './src/index.ts',
      },
      {
        exportEntries: ['./internal/setup-file'],
        entryPoint: './src/rstest-plugin/setup-file.ts',
        dts: false,
      },
      {
        exportEntries: ['./internal/setup-file-with-project-annotations'],
        entryPoint:
          './src/rstest-plugin/setup-file-with-project-annotations.ts',
        dts: false,
      },
      {
        exportEntries: ['./internal/test-utils'],
        entryPoint: './src/rstest-plugin/test-utils.ts',
        dts: false,
      },
    ],
    node: [
      {
        exportEntries: ['./rstest-plugin'],
        entryPoint: './src/rstest-plugin/index.ts',
      },
      {
        exportEntries: ['./postinstall'],
        entryPoint: './src/postinstall.ts',
        dts: false,
      },
      {
        exportEntries: ['./internal/global-setup'],
        entryPoint: './src/rstest-plugin/global-setup.ts',
        dts: false,
      },
    ],
  },
}

export default config
