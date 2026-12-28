// Adapted from @storybook/nextjs-vite/src/routing/types.tsx

export type NextAppDirectory = boolean

export type NextNavigationQuery = Record<string, string | string[] | undefined>

export type NextNavigationSegments =
  | Array<
      string | [string, string | string[]] | [string, string | string[], string]
    >
  | Record<string, string | string[] | undefined>

export interface NextNavigateOptions {
  scroll?: boolean
  transitionTypes?: string[]
}

export interface NextPrefetchOptions {
  kind?: string
  onInvalidate?: () => void
}

/**
 * Mirrors Next.js 16.4's `AppRouterInstance` inline so consumer `.d.ts` files
 * do not leak deep `next/dist/*` imports.
 */
export interface AppRouterInstance {
  back(): void
  forward(): void
  refresh(): void
  hmrRefresh(): void
  push(href: string, options?: NextNavigateOptions): void
  replace(href: string, options?: NextNavigateOptions): void
  prefetch(href: string, options?: NextPrefetchOptions): void
  experimental_gesturePush?(href: string, options?: NextNavigateOptions): void
  readonly bfcacheId: string
}

/**
 * `bfcacheId` is derived contextually by Next.js's `useRouter()` from
 * `LayoutRouterContext` (`'_b_0_'` in Storybook) and is not overridable.
 */
export type NextNavigationParameters = Partial<
  Omit<AppRouterInstance, 'bfcacheId'>
> & {
  pathname?: string
  query?: NextNavigationQuery
  segments?: NextNavigationSegments
}

export type RouteParams = {
  pathname: string
  query: NextNavigationQuery
  segments?: NextNavigationSegments
  [key: string]: any
}
