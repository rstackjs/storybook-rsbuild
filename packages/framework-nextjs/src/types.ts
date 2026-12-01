// Adapted from @storybook/nextjs-vite/src/types.ts
import type { ImageProps } from 'next/image'
import type { ImageProps as LegacyImageProps } from 'next/legacy/image'
import type { NextRouter } from 'next/router'
import type { BuilderOptions } from 'storybook-builder-rsbuild'
import type { StorybookConfig as StorybookConfigReactRsbuild } from 'storybook-react-rsbuild'
import type { CompatibleString } from 'storybook/internal/types'
import type {
  NextAppDirectory,
  NextNavigationParameters,
  NextNavigationQuery,
  NextNavigationSegments,
  RouteParams,
} from './routing/types'

export type {
  NextAppDirectory,
  NextNavigationParameters,
  NextNavigationQuery,
  NextNavigationSegments,
  RouteParams,
}

type FrameworkName = CompatibleString<'storybook-nextjs-rsbuild'>
type BuilderName = CompatibleString<'storybook-builder-rsbuild'>

export type FrameworkOptions = {
  builder?: BuilderOptions
  /**
   * Path to the Next.js configuration file (for example, `../next.config.ts`).
   * Relative paths are resolved against Storybook's `configDir`.
   */
  nextConfigPath?: string
}

type StorybookConfigFramework = {
  framework:
    | FrameworkName
    | {
        name: FrameworkName
        options: FrameworkOptions
      }
  core?: StorybookConfigReactRsbuild['core'] & {
    builder?:
      | BuilderName
      | {
          name: BuilderName
          options: BuilderOptions
        }
  }
}

/**
 * The interface for Storybook configuration in `main.ts` files.
 */
export type StorybookConfig = Omit<
  StorybookConfigReactRsbuild,
  keyof StorybookConfigFramework
> &
  StorybookConfigFramework

export interface NextJsParameters {
  /**
   * Next.js framework configuration.
   *
   * @see https://storybook.rsbuild.rs/guide/framework/nextjs
   */
  nextjs?: {
    /**
     * Enable App Router (`next/navigation`) support for the story.
     * When `true`, `AppRouterProvider` is mounted instead of `PageRouterProvider`.
     *
     * @default false
     */
    appDirectory?: NextAppDirectory

    /**
     * App Router navigation configuration for `next/navigation`
     * (requires `appDirectory: true`).
     */
    navigation?: NextNavigationParameters

    /**
     * Pages Router configuration for `next/router`
     * (used when `appDirectory` is `false` or omitted).
     */
    router?: Partial<NextRouter>

    /**
     * Per-story `next/image` and `next/legacy/image` prop defaults, consumed via
     * `ImageContext` and merged beneath props passed directly to `<Image>`.
     */
    image?: Partial<ImageProps> & Partial<Omit<LegacyImageProps, 'src'>>
  }
}

export interface NextJsTypes {
  parameters: NextJsParameters
}
