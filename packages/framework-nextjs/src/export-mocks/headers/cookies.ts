// Port: @storybook/nextjs-vite/src/export-mocks/headers/cookies.ts
import { fn } from 'storybook/test'
// We need this import to be a singleton, and because it's used in multiple entrypoints
// both in ESM and CJS, importing it via the package name instead of having a local import
// is the only way to achieve it actually being a singleton
// @ts-ignore we must ignore types here as during compilation they are not generated yet
import { headers } from 'storybook-nextjs-rsbuild/headers.mock'
import { RequestCookies } from '../../next-internals'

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

let requestCookiesMock: RequestCookiesMock

export const cookies = fn(() => {
  if (!requestCookiesMock) {
    requestCookiesMock = new RequestCookiesMock(headers())
  }
  return requestCookiesMock
}).mockName('next/headers::cookies()')

const originalRestore = cookies.mockRestore.bind(cookies)

// will be called automatically by the test loader
cookies.mockRestore = () => {
  originalRestore()
  headers.mockRestore()
  const freshHeaders = headers()
  requestCookiesMock = new RequestCookiesMock(freshHeaders)
  freshHeaders.get.mockClear()
  headers.mockClear()
  return cookies
}
