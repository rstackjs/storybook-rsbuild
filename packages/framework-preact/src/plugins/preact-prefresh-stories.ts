import type { RsbuildPlugin } from '@rsbuild/core'

const STORY_FILE = /\.(stories|story)\.[cm]?[jt]sx?$/

// Keeps Prefresh (registered by @rsbuild/plugin-preact) off story files: the builder's
// `enforce: 'post'` export-order-loader appends `__namedExportsOrder` after Prefresh's footer,
// which reads every export on load and throws on the uninitialized binding.
export const preactPrefreshStoriesPlugin = (): RsbuildPlugin => ({
  name: 'storybook:preact-prefresh-stories',
  setup(api) {
    api.modifyBundlerChain({
      order: 'post',
      handler: (chain) => {
        if (!chain.plugins.has('preact-refresh')) {
          return
        }
        chain.plugin('preact-refresh').tap(([refreshOptions = {}, ...rest]) => [
          {
            ...refreshOptions,
            exclude: {
              or: [
                refreshOptions.exclude ?? /[\\/]node_modules[\\/]/,
                STORY_FILE,
              ],
            },
          },
          ...rest,
        ])
      },
    })
  },
})
