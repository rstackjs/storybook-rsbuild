// Port: @storybook/nextjs-vite/src/export-mocks/navigation/index.ts
import * as actual from 'next/dist/client/components/navigation.js'
import { NextjsRouterMocksNotAvailable } from 'storybook/internal/preview-errors'
import type { Mock } from 'storybook/test'
import { fn } from 'storybook/test'
import { getRedirectError, RedirectStatusCode } from '../../next-internals'

let navigationAPI: {
  readonly bfcacheId: string
  push: Mock
  replace: Mock
  forward: Mock
  back: Mock
  prefetch: Mock
  refresh: Mock
  hmrRefresh: Mock
  experimental_gesturePush: Mock
}

/**
 * Creates a next/navigation router API mock. Used internally.
 *
 * @ignore
 * @internal
 */
export const createNavigation = (overrides?: any) => {
  const navigationActions = {
    push: fn().mockName('next/navigation::useRouter().push'),
    replace: fn().mockName('next/navigation::useRouter().replace'),
    forward: fn().mockName('next/navigation::useRouter().forward'),
    back: fn().mockName('next/navigation::useRouter().back'),
    prefetch: fn().mockName('next/navigation::useRouter().prefetch'),
    refresh: fn().mockName('next/navigation::useRouter().refresh'),
    hmrRefresh: fn().mockName('next/navigation::useRouter().hmrRefresh'),
    experimental_gesturePush: fn().mockName(
      'next/navigation::useRouter().experimental_gesturePush',
    ),
  }

  if (overrides) {
    Object.keys(navigationActions).forEach((key) => {
      if (key in overrides && typeof overrides[key] === 'function') {
        ;(navigationActions as any)[key] = fn((...args: any[]) => {
          return overrides[key](...args)
        }).mockName(`useRouter().${key}`)
      }
    })
  }

  // Matches Next.js 16.3+ `useRouter()` (`'_b_' + bfcacheIdNumber + '_'`)
  // where `AppRouterProvider` supplies `bfcacheId: 0`, so
  // `getRouter().bfcacheId === useRouter().bfcacheId === '_b_0_'`.
  navigationAPI = {
    ...navigationActions,
    bfcacheId: '_b_0_',
  }

  return navigationAPI
}

export const getRouter = () => {
  if (!navigationAPI) {
    throw new NextjsRouterMocksNotAvailable({
      importType: 'next/navigation',
    })
  }

  return navigationAPI
}

// re-exports of the actual module
export * from 'next/dist/client/components/navigation.js'

type RedirectTypeValue =
  (typeof actual.RedirectType)[keyof typeof actual.RedirectType]

// mock utilities/overrides (as of Next v14.2.0)
export const redirect = fn(
  (url: string, type: RedirectTypeValue = actual.RedirectType.push): never => {
    throw getRedirectError(url, type, RedirectStatusCode.SeeOther)
  },
).mockName('next/navigation::redirect')

export const permanentRedirect = fn(
  (url: string, type: RedirectTypeValue = actual.RedirectType.push): never => {
    throw getRedirectError(url, type, RedirectStatusCode.PermanentRedirect)
  },
).mockName('next/navigation::permanentRedirect')

// passthrough mocks - keep original implementation but allow for spying
export const useSearchParams = fn(actual.useSearchParams).mockName(
  'next/navigation::useSearchParams',
)
export const usePathname = fn(actual.usePathname).mockName(
  'next/navigation::usePathname',
)
export const useSelectedLayoutSegment = fn(
  actual.useSelectedLayoutSegment,
).mockName('next/navigation::useSelectedLayoutSegment')
export const useSelectedLayoutSegments = fn(
  actual.useSelectedLayoutSegments,
).mockName('next/navigation::useSelectedLayoutSegments')
export const useRouter = fn(actual.useRouter).mockName(
  'next/navigation::useRouter',
)
export const useServerInsertedHTML = fn(actual.useServerInsertedHTML).mockName(
  'next/navigation::useServerInsertedHTML',
)
export const notFound = fn(actual.notFound).mockName(
  'next/navigation::notFound',
)
export const forbidden = fn(actual.forbidden).mockName(
  'next/navigation::forbidden',
)
export const unauthorized = fn(actual.unauthorized).mockName(
  'next/navigation::unauthorized',
)

// Params, not exported by Next.js, is manually declared to avoid inference issues.
interface Params {
  [key: string]: string | string[]
}
export const useParams = fn<() => Params>(actual.useParams).mockName(
  'next/navigation::useParams',
)
