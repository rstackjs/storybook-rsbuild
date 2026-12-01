import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'rstack/test'
// @ts-ignore we must ignore types here as during compilation they are not generated yet
import {
  cookies,
  draftMode,
  headers,
} from 'storybook-nextjs-rsbuild/headers.mock'

describe('next/headers export mock', () => {
  beforeEach(() => {
    cookies.mockRestore()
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

  it('exposes a spyable draftMode mock', () => {
    expect(draftMode.getMockName()).toBe('draftMode')
    expect(typeof draftMode).toBe('function')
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
})
