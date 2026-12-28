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

let headersAdapterPromise:
  (Promise<HeadersAdapterMock> & HeadersAdapterMock) | undefined

export const headers = fn(() => {
  if (headersAdapterPromise === undefined) {
    headersAdapterPromise = createFulfilledAdapterPromise(
      new HeadersAdapterMock(),
    )
  }
  return headersAdapterPromise
}).mockName('next/headers::headers()')

const originalRestore = headers.mockRestore.bind(headers)

// Reset lazily so `restoreAllMocks()` never races with `cookies.mockRestore()`
// or allocates orphaned spies mid-restore.
headers.mockRestore = () => {
  originalRestore()
  headers.mockName('next/headers::headers()')
  headersAdapterPromise = undefined
  return headers
}
