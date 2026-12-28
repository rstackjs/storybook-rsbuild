import {
  useParams,
  usePathname,
  useRouter,
  useSearchParams,
  useSelectedLayoutSegment,
  useSelectedLayoutSegments,
} from 'next/navigation'
import React, { useContext } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, rs } from 'rstack/test'
// @ts-ignore we must ignore types here as during compilation they are not generated yet
import {
  createNavigation,
  getRouter,
} from 'storybook-nextjs-rsbuild/navigation.mock'
import {
  GlobalLayoutRouterContext,
  LayoutRouterContext,
} from '../src/next-internals'
import { AppRouterProvider } from '../src/routing/app-router-provider'
import type { RouteParams } from '../src/routing/types'

function renderWithAppRouter(
  routeParams: RouteParams,
  render: () => React.ReactNode,
) {
  const warnSpy = rs.spyOn(console, 'warn').mockImplementation((message) => {
    if (String(message).includes('outdated JSX transform')) {
      return
    }
    throw new Error(`Unexpected console.warn: ${String(message)}`)
  })
  try {
    return renderToStaticMarkup(
      <AppRouterProvider routeParams={routeParams}>
        {render()}
      </AppRouterProvider>,
    )
  } finally {
    warnSpy.mockRestore()
  }
}

beforeAll(() => {
  createNavigation({})
})

describe('AppRouterProvider', () => {
  it('provides Next.js 16.0–16.4+ GlobalLayoutRouterContext and LayoutRouterContext shapes', () => {
    let globalCtx: any
    let layoutCtx: any

    function Probe() {
      globalCtx = useContext(GlobalLayoutRouterContext)
      layoutCtx = useContext(LayoutRouterContext)
      return null
    }

    renderWithAppRouter(
      { pathname: '/stories', query: { view: 'grid' } },
      () => <Probe />,
    )

    expect(globalCtx.nextUrl).toBe('/stories')
    expect(globalCtx.previousNextUrl).toBeNull()
    expect(globalCtx.buildId).toBe('storybook')
    expect(globalCtx.focusAndScrollRef).toBe(globalCtx.scrollRef)
    expect(globalCtx.scrollRef).toMatchObject({
      apply: false,
      scrollRef: null,
      forceScroll: false,
      hashFragment: null,
      onlyHashChange: false,
    })

    expect(layoutCtx.parentTree).toBe(globalCtx.tree)
    expect(layoutCtx.tree).toBe(globalCtx.tree)
    expect(layoutCtx.parentCacheNode).toEqual({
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
    })
    expect(layoutCtx.parentRenderTree).toEqual({
      data: layoutCtx.parentCacheNode,
    })
    expect(layoutCtx.parentRenderTree.data.bfcacheId).toBe(0)
    expect(layoutCtx).toMatchObject({
      parentSegmentPath: null,
      parentParams: {},
      parentLoadingData: null,
      debugNameContext: '/',
      url: '/stories',
      loading: null,
      isActive: true,
    })
  })

  it('supports next/navigation useRouter() on Next 16.4 with bfcacheId and experimental_gesturePush matching getRouter()', () => {
    const gesturePushImpl = rs.fn()
    createNavigation({
      experimental_gesturePush: gesturePushImpl,
    })

    let routerSnapshot: ReturnType<typeof useRouter> | undefined

    function Probe() {
      routerSnapshot = useRouter()
      return <span>{routerSnapshot.bfcacheId}</span>
    }

    const html = renderWithAppRouter({ pathname: '/', query: {} }, () => (
      <Probe />
    ))

    const api = getRouter()
    expect(html).toBe('<span>_b_0_</span>')
    expect(routerSnapshot).toMatchObject({
      bfcacheId: api.bfcacheId,
      push: api.push,
      replace: api.replace,
      refresh: api.refresh,
      hmrRefresh: api.hmrRefresh,
      back: api.back,
      forward: api.forward,
      prefetch: api.prefetch,
      experimental_gesturePush: api.experimental_gesturePush,
    })

    ;(routerSnapshot as any)?.experimental_gesturePush('/gesture-target')
    expect(gesturePushImpl).toHaveBeenCalledWith('/gesture-target')
  })

  it('preserves array query values and skips undefined query values in useSearchParams()', () => {
    let tags: string[] = []
    let view: string | null = null
    let hasEmpty = true
    let serialized = ''
    let pathname = ''

    function Probe() {
      pathname = usePathname()
      const sp = useSearchParams()
      tags = sp.getAll('tag')
      view = sp.get('view')
      hasEmpty = sp.has('empty')
      serialized = sp.toString()
      return null
    }

    renderWithAppRouter(
      {
        pathname: '/products',
        query: { tag: ['a', 'b'], view: 'grid', empty: undefined },
      },
      () => <Probe />,
    )

    expect(pathname).toBe('/products')
    expect(tags).toEqual(['a', 'b'])
    expect(view).toBe('grid')
    expect(hasEmpty).toBe(false)
    expect(serialized).toBe('tag=a&tag=b&view=grid')
  })

  it('handles object-form segments without throwing on spread and populates useParams()', () => {
    let params: Record<string, string | string[] | undefined> | undefined
    let layoutSegments: string[] | undefined

    function Probe() {
      params = useParams()
      layoutSegments = useSelectedLayoutSegments()
      return null
    }

    renderWithAppRouter(
      {
        pathname: '/users/1',
        query: {},
        segments: { id: '1', roles: ['admin', 'editor'] },
      },
      () => <Probe />,
    )

    expect(params).toEqual({ id: '1', roles: ['admin', 'editor'] })
    expect(layoutSegments).toEqual([])
  })

  it('extracts pathParams from 2-tuple, 3-tuple catch-all, and mixed segments', () => {
    let capturedParams:
      Record<string, string | string[] | undefined> | undefined
    let capturedSegment: string | null = null
    let capturedSegments: string[] = []

    function Probe() {
      capturedParams = useParams()
      capturedSegment = useSelectedLayoutSegment()
      capturedSegments = useSelectedLayoutSegments()
      return null
    }

    // 2-tuple
    renderWithAppRouter(
      { pathname: '/items/42', query: {}, segments: [['id', '42']] },
      () => <Probe />,
    )
    expect(capturedParams).toEqual({ id: '42' })
    expect(capturedSegment).toBe('42')
    expect(capturedSegments).toEqual(['42'])

    // 3-tuple catch-all with array value
    renderWithAppRouter(
      {
        pathname: '/docs/a/b',
        query: {},
        segments: [['slug', ['a', 'b'], 'c']],
      },
      () => <Probe />,
    )
    expect(capturedParams).toEqual({ slug: ['a', 'b'] })
    expect(capturedSegments).toEqual(['a/b'])

    // 3-tuple catch-all with slash-delimited string value
    renderWithAppRouter(
      {
        pathname: '/docs/x/y',
        query: {},
        segments: [['slug', 'x/y', 'oc']],
      },
      () => <Probe />,
    )
    expect(capturedParams).toEqual({ slug: ['x', 'y'] })

    // Mixed static string + tuple
    renderWithAppRouter(
      {
        pathname: '/dashboard/42',
        query: {},
        segments: ['dashboard', ['id', '42']],
      },
      () => <Probe />,
    )
    expect(capturedParams).toEqual({ id: '42' })
    expect(capturedSegment).toBe('dashboard')
    expect(capturedSegments).toEqual(['dashboard', '42'])
  })
})
