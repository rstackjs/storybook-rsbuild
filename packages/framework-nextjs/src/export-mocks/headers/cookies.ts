// Port: @storybook/nextjs-vite/src/export-mocks/headers/cookies.ts
import { fn } from 'storybook/test'
// We need this import to be a singleton, and because it's used in multiple entrypoints
// both in ESM and CJS, importing it via the package name instead of having a local import
// is the only way to achieve it actually being a singleton
// @ts-ignore we must ignore types here as during compilation they are not generated yet
import { headers } from 'storybook-nextjs-rsbuild/headers.mock'
import { RequestCookies } from '../../next-internals'
import { createFulfilledAdapterPromise } from './thenable'

class RequestCookiesMock extends RequestCookies {
  get = fn(super.get.bind(this)).mockName('next/headers::cookies().get')

  getAll = fn(super.getAll.bind(this)).mockName(
    'next/headers::cookies().getAll',
  )

  has = fn(super.has.bind(this)).mockName('next/headers::cookies().has')

  set = fn(super.set.bind(this)).mockName('next/headers::cookies().set')

  delete = fn(super.delete.bind(this)).mockName(
    'next/headers::cookies().delete',
  )
}

// Re-bind `set`'s return type from polymorphic `this` to `RequestCookiesMock`
// so `cookies().set(...)` on the fulfilled-thenable proxy does not infer a
// Promise return type (which would trigger `no-floating-promises`).
type RequestCookiesSetSpy = ReturnType<
  typeof fn<(...args: Parameters<RequestCookies['set']>) => RequestCookiesMock>
>
type RequestCookiesThenable = Promise<RequestCookiesMock> &
  Omit<RequestCookiesMock, 'set'> & {
    set: RequestCookiesSetSpy
  }

let requestCookiesMock: RequestCookiesMock | undefined
let requestCookiesPromise: RequestCookiesThenable | undefined

function resetCookiesAdapter(freshHeaders: ReturnType<typeof headers>): void {
  requestCookiesMock = new RequestCookiesMock(freshHeaders)
  requestCookiesPromise = createFulfilledAdapterPromise(
    requestCookiesMock,
  ) as unknown as RequestCookiesThenable
}

export const cookies = fn(() => {
  if (requestCookiesPromise === undefined) {
    resetCookiesAdapter(headers())
  }
  return requestCookiesPromise!
}).mockName('next/headers::cookies()')

const originalRestore = cookies.mockRestore.bind(cookies)

// will be called automatically by the test loader
cookies.mockRestore = () => {
  originalRestore()
  headers.mockRestore()
  const freshHeaders = headers()
  resetCookiesAdapter(freshHeaders)
  freshHeaders.get.mockClear()
  headers.mockClear()
  return cookies
}
