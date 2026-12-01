import { describe, expect, it, rs } from 'rstack/test'
import {
  createNavigation,
  getRouter,
  notFound,
  permanentRedirect,
  redirect,
  useParams,
  usePathname,
  useRouter,
  useSearchParams,
  useSelectedLayoutSegment,
  useSelectedLayoutSegments,
  useServerInsertedHTML,
} from '../src/export-mocks/navigation/index'
import { isNextRouterError } from '../src/next-internals'

describe('next/navigation export mock', () => {
  it('provides Next.js 16.4 bfcacheId ("_b_0_") and hmrRefresh', () => {
    const api = createNavigation({})

    expect(api.bfcacheId).toBe('_b_0_')
    expect(getRouter()).toBe(api)
    expect(getRouter().bfcacheId).toBe('_b_0_')
    expect(api.hmrRefresh.getMockName()).toBe(
      'next/navigation::useRouter().hmrRefresh',
    )
    expect(api.push.getMockName()).toBe('next/navigation::useRouter().push')
    expect(api.replace.getMockName()).toBe(
      'next/navigation::useRouter().replace',
    )
    expect(api.forward.getMockName()).toBe(
      'next/navigation::useRouter().forward',
    )
    expect(api.back.getMockName()).toBe('next/navigation::useRouter().back')
    expect(api.prefetch.getMockName()).toBe(
      'next/navigation::useRouter().prefetch',
    )
    expect(api.refresh.getMockName()).toBe(
      'next/navigation::useRouter().refresh',
    )
  })

  it('supports custom overrides and ignores non-function action fields', () => {
    const pushImpl = rs.fn()
    const hmrRefreshImpl = rs.fn()
    const api = createNavigation({
      push: pushImpl,
      hmrRefresh: hmrRefreshImpl,
      refresh: undefined,
      pathname: '/ignored-by-actions',
      bfcacheId: '_b_7_',
    })

    api.push('/next')
    api.hmrRefresh()
    api.refresh()

    expect(pushImpl).toHaveBeenCalledWith('/next')
    expect(hmrRefreshImpl).toHaveBeenCalledTimes(1)
    expect(api.refresh).toHaveBeenCalledTimes(1)
    expect(api.bfcacheId).toBe('_b_7_')
  })

  it('throws Next redirect errors from redirect() and permanentRedirect()', () => {
    let redirectErr: any
    try {
      redirect('/login')
    } catch (err) {
      redirectErr = err
    }
    expect(isNextRouterError(redirectErr)).toBe(true)
    expect(redirectErr.digest).toBe('NEXT_REDIRECT;push;/login;303;')

    let permErr: any
    try {
      permanentRedirect('/moved', 'replace')
    } catch (err) {
      permErr = err
    }
    expect(isNextRouterError(permErr)).toBe(true)
    expect(permErr.digest).toBe('NEXT_REDIRECT;replace;/moved;308;')
  })

  it('exposes spyable passthrough mocks for navigation hooks', () => {
    expect(useRouter.getMockName()).toBe('next/navigation::useRouter')
    expect(usePathname.getMockName()).toBe('next/navigation::usePathname')
    expect(useSearchParams.getMockName()).toBe(
      'next/navigation::useSearchParams',
    )
    expect(useParams.getMockName()).toBe('next/navigation::useParams')
    expect(useSelectedLayoutSegment.getMockName()).toBe(
      'next/navigation::useSelectedLayoutSegment',
    )
    expect(useSelectedLayoutSegments.getMockName()).toBe(
      'next/navigation::useSelectedLayoutSegments',
    )
    expect(useServerInsertedHTML.getMockName()).toBe(
      'next/navigation::useServerInsertedHTML',
    )
    expect(notFound.getMockName()).toBe('next/navigation::notFound')
  })
})
