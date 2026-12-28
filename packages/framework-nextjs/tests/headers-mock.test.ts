import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'rstack/test'
import { restoreAllMocks } from 'storybook/test'
// @ts-ignore we must ignore types here as during compilation they are not generated yet
import {
  cookies,
  draftMode,
  headers,
} from 'storybook-nextjs-rsbuild/headers.mock'

describe('next/headers export mock', () => {
  beforeEach(() => {
    cookies.mockRestore()
    draftMode.mockRestore()
  })

  it('wraps headers() in a spyable fn() preserving mockRestore', () => {
    expect(headers.getMockName()).toBe('next/headers::headers()')
    expect(headers.mock.calls.length).toBe(0)

    const h = headers()
    expect(headers.mock.calls.length).toBe(1)

    h.set('x-test', 'hello')
    expect(h.get('x-test')).toBe('hello')
    expect(h.has('x-test')).toBe(true)
    expect(h.set.mock.calls.length).toBe(1)
    expect(h.get.mock.calls.length).toBe(1)

    headers.mockRestore()
    expect(headers.mock.calls.length).toBe(0)
    expect(headers().get('x-test')).toBeNull()
  })

  it('shares singleton header state with cookies() and restores both cleanly', () => {
    expect(cookies.getMockName()).toBe('next/headers::cookies()')

    const c = cookies()
    c.set('session', 'abc123')

    expect(c.get('session')).toEqual({ name: 'session', value: 'abc123' })
    expect(c.has('session')).toBe(true)
    expect(c.getAll('session')).toEqual([{ name: 'session', value: 'abc123' }])
    expect(headers().get('cookie')).toContain('session=abc123')

    c.delete('session')
    expect(c.has('session')).toBe(false)

    cookies.mockRestore()
    expect(cookies.mock.calls.length).toBe(0)
    expect(headers.mock.calls.length).toBe(0)
    expect(cookies().get('session')).toBeUndefined()
  })

  it('provides a stateful, React.use() and await-compatible draftMode() mock', async () => {
    expect(draftMode.getMockName()).toBe('draftMode')

    const d1 = draftMode()
    const d2 = draftMode()
    expect(d1).toBe(d2)
    expect(d1).toBeInstanceOf(Promise)
    expect(d1.isEnabled).toBe(false)

    d1.enable()
    expect(d1.enable.mock.calls.length).toBe(1)
    expect(d1.isEnabled).toBe(true)

    const awaited = await draftMode()
    expect(awaited.isEnabled).toBe(true)
    expect(awaited.enable).toBe(d1.enable)

    function DraftBanner() {
      const dm = React.use(draftMode())
      return React.createElement('div', null, dm.isEnabled ? 'draft' : 'live')
    }

    expect(renderToStaticMarkup(React.createElement(DraftBanner))).toBe(
      '<div>draft</div>',
    )

    awaited.disable()
    expect(d1.disable.mock.calls.length).toBe(1)
    expect(d1.isEnabled).toBe(false)
    expect(renderToStaticMarkup(React.createElement(DraftBanner))).toBe(
      '<div>live</div>',
    )

    d1.enable()
    draftMode.mockRestore()
    expect(draftMode.getMockName()).toBe('draftMode')
    expect(draftMode.mock.calls.length).toBe(0)
    expect((await draftMode()).isEnabled).toBe(false)
  })

  it('returns stable React.use() and await-compatible fulfilled thenables', async () => {
    const h1 = headers()
    const h2 = headers()
    expect(h1).toBe(h2)
    expect(h1).toBeInstanceOf(Promise)

    const c1 = cookies()
    const c2 = cookies()
    expect(c1).toBe(c2)
    expect(c1).toBeInstanceOf(Promise)

    h1.set('x-theme', 'dark')
    c1.set('locale', 'zh-CN')

    const awaitedHeaders = await headers()
    const awaitedCookies = await cookies()
    expect(awaitedHeaders.get('x-theme')).toBe('dark')
    expect(awaitedHeaders.get).toBe(h1.get)
    expect(awaitedCookies.get('locale')).toEqual({
      name: 'locale',
      value: 'zh-CN',
    })
    expect(awaitedCookies.get).toBe(c1.get)

    function RequestReader() {
      const hdrs = React.use(headers())
      const cks = React.use(cookies())
      return React.createElement(
        'div',
        null,
        `${hdrs.get('x-theme')}:${cks.get('locale')?.value}`,
      )
    }

    expect(renderToStaticMarkup(React.createElement(RequestReader))).toBe(
      '<div>dark:zh-CN</div>',
    )
  })

  it('H2: keeps cookies() and headers() synchronized across repeated storybook/test restoreAllMocks() rounds', () => {
    // Round 0 (before any restoreAllMocks): cookies -> headers
    cookies().set('initial', '0')
    expect(headers().get('cookie')).toBe('initial=0')

    // Round 1 after restoreAllMocks: cookies().set -> headers().get
    restoreAllMocks()
    expect(cookies.mock.calls.length).toBe(0)
    expect(headers.mock.calls.length).toBe(0)
    expect(headers().get('cookie')).toBeNull()

    cookies().set('k', 'v')
    expect(cookies().get('k')).toEqual({ name: 'k', value: 'v' })
    expect(headers().get('cookie')).toBe('k=v')

    // Round 2 after restoreAllMocks: pre-set headers().set('cookie', ...) -> cookies().get
    restoreAllMocks()
    expect(cookies.mock.calls.length).toBe(0)
    expect(headers.mock.calls.length).toBe(0)

    headers().set('cookie', 'a=1')
    expect(cookies().get('a')).toEqual({ name: 'a', value: '1' })
    expect(cookies().get('k')).toBeUndefined()

    // Subsequent writes through cookies() keep updating the same headers() adapter
    cookies().set('b', '2')
    expect(headers().get('cookie')).toBe('a=1; b=2')

    // Restoring headers alone also rebinds cookies() on next access
    headers.mockRestore()
    expect(cookies().get('a')).toBeUndefined()
    cookies().set('c', '3')
    expect(headers().get('cookie')).toBe('c=3')
  })
})
