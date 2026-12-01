import type { PluginReactNativeWebOptions } from 'rsbuild-plugin-react-native-web'
import type {
  FrameworkOptions as FrameworkOptionsBase,
  StorybookConfig as StorybookConfigBase,
} from 'storybook-react-rsbuild'
import type { CompatibleString } from 'storybook/internal/types'

type FrameworkName = CompatibleString<'storybook-react-native-web-rsbuild'>

export type FrameworkOptions = FrameworkOptionsBase & {
  /**
   * Additional node_modules that need to be transpiled.
   * Many React Native packages ship untranspiled code.
   * By default, packages starting with `react-native`, `@react-native`, `expo`, and `@expo`
   * are already included.
   *
   * @example ['react-native-reanimated', 'nativewind']
   */
  modulesToTranspile?: string[]
  /**
   * Options passed to the React Native Web Rsbuild plugin.
   */
  pluginOptions?: PluginReactNativeWebOptions
}

/**
 * The interface for Storybook configuration in `main.ts` files.
 */
export type StorybookConfig = Omit<StorybookConfigBase, 'framework'> & {
  framework:
    | FrameworkName
    | {
        name: FrameworkName
        options: FrameworkOptions
      }
}
