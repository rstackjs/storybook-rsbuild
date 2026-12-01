// Port: @storybook/nextjs-vite/src/routing/app-router-provider.tsx
import React, { useMemo } from 'react'
// We need this import to be a singleton, and because it's used in multiple entrypoints
// both in ESM and CJS, importing it via the package name instead of having a local import
// is the only way to achieve it actually being a singleton
// @ts-ignore we must ignore types here as during compilation they are not generated yet
import { getRouter } from 'storybook-nextjs-rsbuild/navigation.mock'
import {
  AppRouterContext,
  type FlightRouterState,
  GlobalLayoutRouterContext,
  LayoutRouterContext,
  PAGE_SEGMENT_KEY,
  PathnameContext,
  PathParamsContext,
  SearchParamsContext,
} from '../next-internals'
import type { NextNavigationSegments, RouteParams } from './types'

type Params = Record<string, string | Array<string> | undefined>

type AppRouterProviderProps = {
  routeParams: RouteParams
}

type ArraySegmentEntry = Extract<NextNavigationSegments, Array<any>>[number]

const normalizeTreeSegment = (segment: ArraySegmentEntry): unknown => {
  if (Array.isArray(segment) && Array.isArray(segment[1])) {
    const joined = segment[1].join('/')
    return segment.length > 2
      ? [segment[0], joined, segment[2]]
      : [segment[0], joined]
  }
  return segment
}

const getParallelRoutes = (
  segmentsList: Array<ArraySegmentEntry>,
): FlightRouterState => {
  const segment = segmentsList.shift()
  if (segment) {
    return [
      normalizeTreeSegment(segment) as FlightRouterState[0],
      { children: getParallelRoutes(segmentsList) },
    ]
  }
  return [] as any
}

export const AppRouterProvider: React.FC<
  React.PropsWithChildren<AppRouterProviderProps>
> = ({ children, routeParams }) => {
  const { pathname, query, segments } = routeParams

  const tree: FlightRouterState = useMemo(
    () => [
      pathname,
      {
        children: getParallelRoutes(
          Array.isArray(segments) ? [...segments] : [],
        ),
      },
    ],
    [pathname, segments],
  )

  const pathParams = useMemo(() => {
    const params: Params = {}
    if (!segments) {
      return params
    }

    if (Array.isArray(segments)) {
      for (const entry of segments) {
        if (!Array.isArray(entry) || typeof entry[0] !== 'string') {
          continue
        }
        const [key, value, type] = entry
        if (
          value === undefined ||
          (typeof value === 'string' && value.startsWith(PAGE_SEGMENT_KEY))
        ) {
          continue
        }
        if (type === 'c' || type === 'oc') {
          params[key] = Array.isArray(value) ? value : value.split('/')
        } else {
          params[key] = value
        }
      }
      return params
    }

    if (typeof segments === 'object') {
      for (const [key, value] of Object.entries(segments)) {
        params[key] = value
      }
    }

    return params
  }, [segments])

  const searchParams = useMemo(() => {
    const sp = new URLSearchParams()
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value === undefined) {
          continue
        }
        if (Array.isArray(value)) {
          for (const item of value) {
            sp.append(key, item)
          }
        } else {
          sp.append(key, value)
        }
      }
    }
    return sp
  }, [query])

  const cacheNode = useMemo(
    () => ({
      rsc: null,
      prefetchRsc: null,
      prefetchHead: null,
      head: null,
      varyParams: null,
      slots: null,
      parallelRoutes: new Map(),
      lazyData: null,
      loading: null,
      scrollRef: null,
      bfcacheId: 0,
    }),
    [],
  )

  const scrollHandlerRef = useMemo(
    () => ({
      apply: false,
      scrollRef: null,
      forceScroll: false,
      hashFragment: null,
      segmentPaths: [tree],
      onlyHashChange: false,
    }),
    [tree],
  )

  // Provide both Next 16.0–16.3 (`focusAndScrollRef`, `parentCacheNode`) and
  // Next 16.4+ (`scrollRef`, `parentRenderTree`) fields so `useRouter()` and
  // layout hooks work cleanly across all Next 16 minors.
  const globalLayoutRouterValue = useMemo(
    () => ({
      changeByServerResponse() {
        // NOOP
      },
      buildId: 'storybook',
      tree,
      focusAndScrollRef: scrollHandlerRef,
      scrollRef: scrollHandlerRef,
      nextUrl: pathname,
      previousNextUrl: null,
    }),
    [pathname, scrollHandlerRef, tree],
  )

  const layoutRouterValue = useMemo(
    () => ({
      childNodes: new Map(),
      tree,
      parentTree: tree,
      parentCacheNode: cacheNode,
      parentRenderTree: { data: cacheNode },
      parentSegmentPath: null,
      parentParams: pathParams,
      parentLoadingData: null,
      debugNameContext: '/',
      url: pathname,
      loading: null,
      isActive: true,
    }),
    [cacheNode, pathParams, pathname, tree],
  )

  // https://github.com/vercel/next.js/blob/canary/packages/next/src/client/components/app-router.tsx#L436
  return (
    <PathParamsContext.Provider value={pathParams}>
      <PathnameContext.Provider value={pathname}>
        <SearchParamsContext.Provider value={searchParams}>
          <GlobalLayoutRouterContext.Provider
            value={globalLayoutRouterValue as any}
          >
            <AppRouterContext.Provider value={getRouter()}>
              <LayoutRouterContext.Provider value={layoutRouterValue as any}>
                {children}
              </LayoutRouterContext.Provider>
            </AppRouterContext.Provider>
          </GlobalLayoutRouterContext.Provider>
        </SearchParamsContext.Provider>
      </PathnameContext.Provider>
    </PathParamsContext.Provider>
  )
}
