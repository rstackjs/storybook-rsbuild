import {
  useRouter as useAppRouter,
  useParams,
  usePathname,
  useSearchParams,
} from 'next/navigation'
import { createRequire } from 'node:module'
import React, { useContext } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, rs } from 'rstack/test'
import type { Addon_StoryContext } from 'storybook/internal/types'
// @ts-ignore we must ignore types here as during compilation they are not generated yet
import { ImageContext } from 'storybook-nextjs-rsbuild/image-context'
// @ts-ignore we must ignore types here as during compilation they are not generated yet
import {
  createNavigation,
  getRouter as getNavigationRouter,
} from 'storybook-nextjs-rsbuild/navigation.mock'
import { HeadManagerDecorator } from '../src/head-manager/decorator'
import { ImageDecorator } from '../src/images/decorator'
import type { FrameworkOptions, Meta, Preview, StoryObj } from '../src/index'
import {
  AppRouterContext,
  getRedirectError,
  HeadManagerContext,
  RedirectStatusCode,
  RouterContext,
} from '../src/next-internals'
import { StyledJsxDecorator } from '../src/styled-jsx/decorator'

// Rstest wraps external CJS modules in `vm.SyntheticModule` by eagerly reading
// every `Object.getOwnPropertyNames(mod)` key. `next/dist/client/router.js`
// exports `singletonRouter` directly with non-enumerable getters (`pathname`,
// `query`, ...) that throw `No router instance found` while `.router` is null.
// Prime `.router` via CJS `require` before dynamically importing modules that
// load `router.mock` (each test then seeds its real mock via `createRouter()`).
const cjsRequire = createRequire(import.meta.url)

let createRouter: typeof import('../src/export-mocks/router/index').createRouter
let getPageRouter: typeof import('../src/export-mocks/router/index').getRouter
let usePagesRouter: typeof import('../src/export-mocks/router/index').useRouter
let RouterDecorator: typeof import('../src/routing/decorator').RouterDecorator
let loaders: typeof import('../src/preview').loaders
let previewParameters: typeof import('../src/preview').parameters

beforeAll(async () => {
  const nextSingletonRouter = cjsRequire('next/dist/client/router.js')
  if (!nextSingletonRouter.router) {
    nextSingletonRouter.router = {}
  }

  // @ts-ignore we must ignore types here as during compilation they are not generated yet
  const routerMock = await import('storybook-nextjs-rsbuild/router.mock')
  createRouter = routerMock.createRouter
  getPageRouter = routerMock.getRouter
  usePagesRouter = routerMock.useRouter

  const decoratorMod = await import('../src/routing/decorator')
  RouterDecorator = decoratorMod.RouterDecorator

  const previewMod = await import('../src/preview')
  loaders = previewMod.loaders
  previewParameters = previewMod.parameters
})

function renderWithWarnGuard(render: () => React.ReactNode) {
  const warnSpy = rs.spyOn(console, 'warn').mockImplementation((message) => {
    if (String(message).includes('outdated JSX transform')) {
      return
    }
    throw new Error(`Unexpected console.warn: ${String(message)}`)
  })
  try {
    return renderToStaticMarkup(<>{render()}</>)
  } finally {
    warnSpy.mockRestore()
  }
}

function renderDecorated(
  Story: React.FC,
  nextjsParameters?: Record<string, unknown>,
) {
  return renderWithWarnGuard(() =>
    RouterDecorator(Story, {
      parameters: nextjsParameters ? { nextjs: nextjsParameters } : {},
    } as unknown as Addon_StoryContext),
  )
}

describe('RouterDecorator mutual exclusivity', () => {
  it('mounts ONLY AppRouterProvider when appDirectory is true', () => {
    createNavigation({})

    let appRouterBfcacheId = ''
    let pathname = ''
    let tags: string[] = []
    let params: Record<string, string | string[] | undefined> = {}
    let pageRouterContextValue: unknown = 'sentinel'

    const Story = () => {
      const router = useAppRouter()
      appRouterBfcacheId = router.bfcacheId
      pathname = usePathname()
      tags = useSearchParams().getAll('tag')
      params = useParams()
      pageRouterContextValue = useContext(RouterContext)
      return <span>app:{pathname}</span>
    }

    const html = renderDecorated(Story, {
      appDirectory: true,
      navigation: {
        pathname: '/products/42',
        query: { tag: ['a', 'b'] },
        segments: [['id', '42']],
      },
    })

    expect(html).toBe('<span>app:/products/42</span>')
    expect(appRouterBfcacheId).toBe('_b_0_')
    expect(pathname).toBe('/products/42')
    expect(tags).toEqual(['a', 'b'])
    expect(params).toEqual({ id: '42' })
    expect(pageRouterContextValue).toBeNull()
  })

  it('mounts ONLY PageRouterProvider when appDirectory is false or omitted', () => {
    createRouter({ pathname: '/legacy', query: { tab: 'info' } })

    let pagePathname = ''
    let pageQuery: Record<string, unknown> = {}
    let appRouterContextValue: unknown = 'sentinel'
    const appRouterErrors: Error[] = []

    const Story = () => {
      const pageRouter = usePagesRouter()
      pagePathname = pageRouter.pathname
      pageQuery = pageRouter.query
      appRouterContextValue = useContext(AppRouterContext)
      try {
        useAppRouter()
      } catch (err) {
        appRouterErrors.push(err as Error)
      }
      return <span>pages:{pagePathname}</span>
    }

    // Default (omitted)
    expect(renderDecorated(Story)).toBe('<span>pages:/legacy</span>')
    expect(pagePathname).toBe('/legacy')
    expect(pageQuery).toEqual({ tab: 'info' })
    expect(appRouterContextValue).toBeNull()
    expect(appRouterErrors[0]?.message).toContain(
      'invariant expected app router to be mounted',
    )

    // Explicit false
    appRouterErrors.length = 0
    expect(renderDecorated(Story, { appDirectory: false })).toBe(
      '<span>pages:/legacy</span>',
    )
    expect(appRouterErrors[0]?.message).toContain(
      'invariant expected app router to be mounted',
    )
  })

  it('forwards router pathname/query fallback when appDirectory is true and navigation omits them', () => {
    createNavigation({})

    let pathname = ''
    let queryVal: string | null = null

    const Story = () => {
      pathname = usePathname()
      queryVal = useSearchParams().get('tab')
      return <span>{pathname}</span>
    }

    renderDecorated(Story, {
      appDirectory: true,
      router: { pathname: '/from-router', query: { tab: 'details' } },
    })
    expect(pathname).toBe('/from-router')
    expect(queryVal).toBe('details')

    // navigation overrides router when both are present
    renderDecorated(Story, {
      appDirectory: true,
      router: { pathname: '/from-router', query: { tab: 'old' } },
      navigation: { pathname: '/from-navigation', query: { tab: 'new' } },
    })
    expect(pathname).toBe('/from-navigation')
    expect(queryVal).toBe('new')
  })

  it('warns in development when parameters.nextjs.navigation is set without appDirectory: true', () => {
    createRouter({ pathname: '/legacy' })
    const warnSpy = rs.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      renderToStaticMarkup(
        <>
          {RouterDecorator(
            () => (
              <span>pages</span>
            ),
            {
              parameters: {
                nextjs: {
                  navigation: { pathname: '/ignored' },
                },
              },
            } as unknown as Addon_StoryContext,
          )}
        </>,
      )

      expect(
        warnSpy.mock.calls.some((args) =>
          String(args[0]).includes('parameters.nextjs.navigation'),
        ),
      ).toBe(true)
    } finally {
      warnSpy.mockRestore()
    }
  })

  it('provides typed Meta, StoryObj, Preview, and FrameworkOptions from package entrypoint', () => {
    function Demo({ label }: { label: string }) {
      return <span>{label}</span>
    }

    const opts: FrameworkOptions = {
      strictMode: true,
      nextConfigPath: './next.config.ts',
    }
    const preview: Preview = {
      parameters: {
        nextjs: {
          appDirectory: true,
          navigation: { pathname: '/home' },
        },
      },
    }
    const meta = {
      component: Demo,
      args: { label: 'hi' },
      parameters: {
        layout: 'centered',
        nextjs: {
          appDirectory: true,
          navigation: { pathname: '/demo', query: { q: '1' } },
          image: { loading: 'eager' },
        },
      },
    } satisfies Meta<typeof Demo>
    const story: StoryObj<typeof meta> = {
      parameters: {
        nextjs: {
          appDirectory: false,
          router: { pathname: '/legacy' },
        },
      },
    }

    // Compile-time check: invalid nextjs parameter types are rejected
    const _invalidPreview: Preview = {
      parameters: {
        nextjs: {
          // @ts-expect-error -- appDirectory must be boolean
          appDirectory: 'yes',
        },
      },
    }
    const _invalidNavigation: Meta<typeof Demo> = {
      component: Demo,
      parameters: {
        nextjs: {
          navigation: {
            // @ts-expect-error -- bfcacheId is derived by useRouter() and not overridable
            bfcacheId: '_b_7_',
          },
        },
      },
    }

    expect(opts.strictMode).toBe(true)
    expect(meta.parameters.nextjs.appDirectory).toBe(true)
    expect(preview.parameters?.nextjs?.appDirectory).toBe(true)
    expect(story.parameters?.nextjs?.appDirectory).toBe(false)
    expect(_invalidPreview).toBeDefined()
    expect(_invalidNavigation).toBeDefined()
  })
})

describe('preview loaders & error suppression', () => {
  it('seeds navigation with navigation taking precedence over router when appDirectory is true', async () => {
    const routerPush = rs.fn()
    const navPush = rs.fn()
    const routerBack = rs.fn()

    await loaders({
      globals: { locale: 'en' },
      parameters: {
        nextjs: {
          appDirectory: true,
          router: { push: routerPush, back: routerBack },
          navigation: { push: navPush },
        },
      },
    } as any)

    const nav = getNavigationRouter()
    nav.push('/from-nav')
    nav.back()

    expect(navPush).toHaveBeenCalledWith('/from-nav')
    expect(routerPush).not.toHaveBeenCalled()
    expect(routerBack).toHaveBeenCalledTimes(1)
  })

  it('seeds pages router with globals.locale when appDirectory is false', async () => {
    await loaders({
      globals: { locale: 'fr' },
      parameters: {
        nextjs: {
          router: { pathname: '/bonjour' },
        },
      },
    } as any)

    const router = getPageRouter()
    expect(router.pathname).toBe('/bonjour')
    expect((router as any).locale).toBe('fr')
  })

  it('suppresses both string and Error async-client-component errors and Next redirect errors in onCaughtError', () => {
    const errorSpy = rs.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const { rootOptions } = previewParameters.react

      rootOptions.onCaughtError(
        getRedirectError('/target', 'push', RedirectStatusCode.SeeOther),
      )
      rootOptions.onCaughtError(
        'Only Server Components can be async at the moment.',
      )
      rootOptions.onCaughtError(
        new Error('A component was suspended by an uncached promise.'),
      )
      expect(errorSpy).not.toHaveBeenCalled()

      const regularError = new Error('boom')
      rootOptions.onCaughtError(regularError)
      expect(errorSpy).toHaveBeenCalledWith(regularError)
    } finally {
      errorSpy.mockRestore()
    }
  })

  it('allows createRouter(undefined) without throwing', () => {
    const router = createRouter(undefined)
    expect(router.pathname).toBe('/')
    expect(router.isReady).toBe(true)
  })
})

describe('ImageDecorator, HeadManagerDecorator, and StyledJsxDecorator', () => {
  it('provides ImageContext value from parameters.nextjs.image', () => {
    let seen: unknown
    const Story = () => {
      seen = useContext(ImageContext)
      return <span>img</span>
    }

    renderWithWarnGuard(() =>
      ImageDecorator(Story, {
        parameters: {
          nextjs: { image: { unoptimized: true, priority: true } },
        },
      } as unknown as Addon_StoryContext),
    )

    expect(seen).toEqual({ unoptimized: true, priority: true })
  })

  it('provides HeadManagerContext with getIsSsr() returning false', () => {
    let hm: { getIsSsr?: () => boolean; updateHead?: unknown } | undefined
    const Story = () => {
      hm = useContext(HeadManagerContext)
      return <span>head</span>
    }

    renderWithWarnGuard(() => HeadManagerDecorator(Story))

    expect(hm?.getIsSsr?.()).toBe(false)
    expect(typeof hm?.updateHead).toBe('function')
  })

  it('wraps stories with StyledJsxDecorator StyleRegistry', () => {
    const Story = () => <span>styled</span>
    const html = renderWithWarnGuard(() => StyledJsxDecorator(Story))
    expect(html).toBe('<span>styled</span>')
  })
})
