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
})
