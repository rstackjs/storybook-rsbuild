import { afterEach, describe, expect, it } from 'rstack/test'
// @ts-expect-error -- uncompiled JS loader helper
import { makeDefaultLoader } from '../loaders/next-image-default-loader.js'

describe('next-image-default-loader', () => {
  const originalLocation = globalThis.location
  const loader = makeDefaultLoader('next/image')

  afterEach(() => {
    if (originalLocation === undefined) {
      delete (globalThis as { location?: Location }).location
    } else {
      Object.defineProperty(globalThis, 'location', {
        value: originalLocation,
        configurable: true,
        writable: true,
      })
    }
  })

  it('formats root-relative and remote image URLs in Node without globalThis.location', () => {
    delete (globalThis as { location?: Location }).location

    expect(loader({ src: '/logo.png', width: 100 })).toBe(
      '/logo.png?w=100&q=75',
    )
    expect(loader({ src: '/logo.png?v=1', width: 200, quality: 90 })).toBe(
      '/logo.png?v=1&w=200&q=90',
    )
    expect(loader({ src: '/logo.png?w=64&q=80', width: 200 })).toBe(
      '/logo.png?w=64&q=80',
    )
    expect(
      loader({ src: 'https://example.com/hero.jpg', width: 640, quality: 80 }),
    ).toBe('https://example.com/hero.jpg?w=640&q=80')
  })

  it('falls back when globalThis.location.href is non-HTTP (e.g. about:blank)', () => {
    Object.defineProperty(globalThis, 'location', {
      value: { href: 'about:blank' },
      configurable: true,
      writable: true,
    })

    expect(loader({ src: '/banner.png', width: 320 })).toBe(
      '/banner.png?w=320&q=75',
    )
  })

  it('resolves relative paths against an HTTP browser location when available', () => {
    Object.defineProperty(globalThis, 'location', {
      value: { href: 'http://127.0.0.1:6115/nested/iframe.html' },
      configurable: true,
      writable: true,
    })

    expect(loader({ src: 'assets/logo.png', width: 120 })).toBe(
      '/nested/assets/logo.png?w=120&q=75',
    )
  })

  it('throws a descriptive error when src or width is missing', () => {
    expect(() => loader({ src: '', width: 0 })).toThrow(
      /Next Image Optimization requires src, width/,
    )
  })
})
