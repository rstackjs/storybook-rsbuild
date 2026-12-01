// Port: @storybook/nextjs-vite/src/export-mocks/headers/headers.ts
import { fn } from 'storybook/test'
import { HeadersAdapter } from '../../next-internals'
import { createFulfilledAdapterPromise } from './thenable'

class HeadersAdapterMock extends HeadersAdapter {
  constructor() {
    super({})
  }

  append = fn(super.append.bind(this)).mockName(
    'next/headers::headers().append',
  )

  delete = fn(super.delete.bind(this)).mockName(
    'next/headers::headers().delete',
  )

  get = fn(super.get.bind(this)).mockName('next/headers::headers().get')

  has = fn(super.has.bind(this)).mockName('next/headers::headers().has')

  set = fn(super.set.bind(this)).mockName('next/headers::headers().set')

  forEach = fn(super.forEach.bind(this)).mockName(
    'next/headers::headers().forEach',
  )

  entries = fn(super.entries.bind(this)).mockName(
    'next/headers::headers().entries',
  )

  keys = fn(super.keys.bind(this)).mockName('next/headers::headers().keys')

  values = fn(super.values.bind(this)).mockName(
    'next/headers::headers().values',
  )
}

let headersAdapterMock: HeadersAdapterMock | undefined
let headersAdapterPromise:
  (Promise<HeadersAdapterMock> & HeadersAdapterMock) | undefined

function resetHeadersAdapter(): void {
  headersAdapterMock = new HeadersAdapterMock()
  headersAdapterPromise = createFulfilledAdapterPromise(headersAdapterMock)
}

export const headers = fn(() => {
  if (headersAdapterPromise === undefined) {
    resetHeadersAdapter()
  }
  return headersAdapterPromise!
}).mockName('next/headers::headers()')

const originalRestore = headers.mockRestore.bind(headers)

// This fn is called by ./cookies to restore the headers in the right order
headers.mockRestore = () => {
  originalRestore()
  headers.mockName('next/headers::headers()')
  resetHeadersAdapter()
  return headers
}
