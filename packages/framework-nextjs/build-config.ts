import type { BuildEntries } from 'storybook-rsbuild-scripts/create-rslib-config'

const config: BuildEntries = {
  entries: {
    browser: [
      {
        exportEntries: ['.'],
        entryPoint: './src/index.ts',
      },
      {
        exportEntries: ['./preview'],
        entryPoint: './src/preview.tsx',
      },
      {
        exportEntries: ['./image-context'],
        entryPoint: './src/image-context.ts',
      },
      {
        exportEntries: ['./cache.mock'],
        entryPoint: './src/export-mocks/cache/index.ts',
      },
      {
        exportEntries: ['./headers.mock'],
        entryPoint: './src/export-mocks/headers/index.ts',
      },
      {
        exportEntries: ['./link.mock'],
        entryPoint: './src/export-mocks/link/index.tsx',
      },
      {
        exportEntries: ['./navigation.mock'],
        entryPoint: './src/export-mocks/navigation/index.ts',
      },
      {
        exportEntries: ['./router.mock'],
        entryPoint: './src/export-mocks/router/index.ts',
      },
    ],
    node: [
      {
        exportEntries: ['./preset'],
        entryPoint: './src/preset.ts',
      },
      {
        exportEntries: ['./node'],
        entryPoint: './src/node/index.ts',
      },
    ],
  },
  extraOutputs: {
    './empty-module': './loaders/empty-module.cjs',
    './next-image-loader-stub': './loaders/next-image-loader-stub.cjs',
    './next-image-mock': './loaders/next-image-mock.js',
    './next-legacy-image-mock': './loaders/next-legacy-image-mock.js',
    './storybook-nextjs-font-loader':
      './loaders/storybook-nextjs-font-loader.cjs',
    './swc-loader-shim': './loaders/swc-loader-shim.cjs',
  },
}

export default config
