import {
  cacheLife,
  cacheTag,
  io,
  refresh,
  revalidatePath,
  revalidateTag,
  unstable_cache,
  updateTag,
} from 'next/cache'
import { cookies, draftMode, headers } from 'next/headers'
import { useEffect, useState } from 'react'
import type { Meta, StoryObj } from 'storybook-nextjs-rsbuild'
import { revalidatePath as mockRevalidatePath } from 'storybook-nextjs-rsbuild/cache.mock'
import {
  cookies as mockCookies,
  draftMode as mockDraftMode,
  headers as mockHeaders,
} from 'storybook-nextjs-rsbuild/headers.mock'
import { fn } from 'storybook/test'

interface MockProbeState {
  headerValue: string
  cookieValue: string
  draftEnabled: string
  cachedResult: string
  revalidatedPath: string
  ioResolved: string
}

function NextMocksProbe() {
  const [state, setState] = useState<MockProbeState | null>(null)

  useEffect(() => {
    let active = true
    const run = async () => {
      mockHeaders().set('x-sb-header', 'hello-header')
      mockCookies().set('sb-cookie', 'hello-cookie')

      const reqHeaders = await headers()
      const reqCookies = await cookies()
      const draft = await draftMode()

      revalidatePath('/products')
      revalidateTag('products', 'max')
      updateTag('products')
      cacheLife('minutes')
      cacheTag('products')
      refresh()

      const cachedDouble = unstable_cache(
        async (n: number) => n * 2,
        ['double'],
      )
      const doubled = await cachedDouble(21)
      await io()

      const lastRevalidated = mockRevalidatePath.mock.calls.at(-1)?.[0]

      if (active) {
        setState({
          headerValue: reqHeaders.get('x-sb-header') ?? '<missing>',
          cookieValue: reqCookies.get('sb-cookie')?.value ?? '<missing>',
          draftEnabled: String(draft.isEnabled),
          cachedResult: String(doubled),
          revalidatedPath: String(lastRevalidated ?? '<missing>'),
          ioResolved: 'ok',
        })
      }
    }

    void run()
    return () => {
      active = false
    }
  }, [])

  if (!state) {
    return <div data-testid="next-mocks-loading">loading</div>
  }

  return (
    <div data-testid="next-mocks-probe">
      <div data-testid="headers-probe">header: {state.headerValue}</div>
      <div data-testid="cookies-probe">cookie: {state.cookieValue}</div>
      <div data-testid="draftmode-probe">draftMode: {state.draftEnabled}</div>
      <div data-testid="cache-probe">cached: {state.cachedResult}</div>
      <div data-testid="revalidate-probe">
        revalidated: {state.revalidatedPath}
      </div>
      <div data-testid="io-probe">io: {state.ioResolved}</div>
    </div>
  )
}

const meta = {
  title: 'Stories/NextMocks',
  component: NextMocksProbe,
  beforeEach() {
    mockDraftMode.mockResolvedValue({
      isEnabled: true,
      enable: fn(),
      disable: fn(),
    } as Awaited<ReturnType<typeof draftMode>>)
  },
} satisfies Meta<typeof NextMocksProbe>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}
