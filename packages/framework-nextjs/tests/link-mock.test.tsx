// Port: @storybook/nextjs-vite/src/export-mocks/link/index.test.tsx
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, rs } from 'rstack/test'
import { onMockCall } from 'storybook/test'
import MockLink, { Link, useLinkStatus } from '../src/export-mocks/link/index'

const renderMarkup = (element: React.ReactElement) => {
  const warnSpy = rs.spyOn(console, 'warn').mockImplementation((message) => {
    if (String(message).includes('outdated JSX transform')) {
      return
    }
    throw new Error(`Unexpected console.warn: ${String(message)}`)
  })
  try {
    return renderToStaticMarkup(element)
  } finally {
    warnSpy.mockRestore()
  }
}

const renderHref = (props: Record<string, unknown>) => {
  const html = renderMarkup(React.createElement(MockLink, props, 'User'))
  return /href="([^"]*)"/.exec(html)?.[1]
}

const makeClickEvent = (overrides: Record<string, unknown> = {}) => {
  const attrs = (overrides.attrs ?? {}) as Record<string, string | undefined>
  const { attrs: _attrs, ...rest } = overrides
  const e = {
    defaultPrevented: false,
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    nativeEvent: { which: 1 },
    currentTarget: {
      getAttribute: (name: string) => attrs[name] ?? null,
      hasAttribute: (name: string) =>
        name in attrs && attrs[name] !== undefined,
    },
    preventDefault() {
      e.defaultPrevented = true
    },
    ...rest,
  }
  return e as unknown as React.MouseEvent<HTMLAnchorElement>
}

const getAnchorOnClick = (
  props: Record<string, unknown>,
  children: React.ReactNode = 'User',
) =>
  (MockLink as any).render({ ...props, children }, null).props.onClick as (
    e: React.MouseEvent<HTMLAnchorElement>,
  ) => void

describe('next/link mock', () => {
  const originalTrailingSlash = process.env.__NEXT_TRAILING_SLASH
  const originalManualTrailingSlash = process.env.__NEXT_MANUAL_TRAILING_SLASH
  const originalBasePath = process.env.__NEXT_ROUTER_BASEPATH
  const originalManualBasePath = process.env.__NEXT_MANUAL_CLIENT_BASE_PATH

  afterEach(() => {
    if (originalTrailingSlash === undefined) {
      delete process.env.__NEXT_TRAILING_SLASH
    } else {
      process.env.__NEXT_TRAILING_SLASH = originalTrailingSlash
    }
    if (originalManualTrailingSlash === undefined) {
      delete process.env.__NEXT_MANUAL_TRAILING_SLASH
    } else {
      process.env.__NEXT_MANUAL_TRAILING_SLASH = originalManualTrailingSlash
    }
    if (originalBasePath === undefined) {
      delete process.env.__NEXT_ROUTER_BASEPATH
    } else {
      process.env.__NEXT_ROUTER_BASEPATH = originalBasePath
    }
    if (originalManualBasePath === undefined) {
      delete process.env.__NEXT_MANUAL_CLIENT_BASE_PATH
    } else {
      process.env.__NEXT_MANUAL_CLIENT_BASE_PATH = originalManualBasePath
    }
  })

  it('exports Link as an alias for default MockLink and provides useLinkStatus()', () => {
    expect(Link).toBe(MockLink)
    expect(MockLink.displayName).toBe('NextLink')
    expect(useLinkStatus()).toEqual({ pending: false })
    expect(useLinkStatus.getMockName()).toBe('next/link::useLinkStatus')
  })

  it('renders the resolved `as` URL instead of the `href` template when `as` is provided', () => {
    expect(renderHref({ href: '/users/[id]', as: '/users/123' })).toBe(
      '/users/123',
    )
  })

  it('resolves an `as` UrlObject the same way it resolves `href`', () => {
    expect(
      renderHref({
        href: '/users/[id]',
        as: { pathname: '/users/123', query: { tab: 'x' } },
      }),
    ).toBe('/users/123?tab=x')
  })

  it('falls back to `href` when `as` is not provided', () => {
    expect(renderHref({ href: '/about' })).toBe('/about')
    expect(
      renderHref({ href: { pathname: '/about', query: { ref: 'nav' } } }),
    ).toBe('/about?ref=nav')
  })

  it('preserves array and string query parameters in UrlObject hrefs', () => {
    expect(
      renderHref({
        href: { pathname: '/search', query: { tag: ['a', 'b'], page: 2 } },
      }),
    ).toBe('/search?tag=a&amp;tag=b&amp;page=2')
    expect(
      renderHref({
        href: { pathname: '/search', query: 'tag=a&tag=b' },
      }),
    ).toBe('/search?tag=a&amp;tag=b')
    expect(
      renderHref({
        href: { pathname: '/search', query: { empty: null, flag: true } },
      }),
    ).toBe('/search?empty=&amp;flag=true')
  })

  it('prefixes the hash of a UrlObject href with `#` without doubling', () => {
    expect(
      renderHref({
        href: { pathname: '/blog', query: { page: '2' }, hash: 'list' },
      }),
    ).toBe('/blog?page=2#list')
    expect(renderHref({ href: { hash: 'section' } })).toBe('#section')
    expect(renderHref({ href: { hash: '#x' } })).toBe('#x')
    expect(renderHref({ href: { pathname: '/blog', hash: '#list' } })).toBe(
      '/blog#list',
    )
  })

  it('preserves search, protocol, hostname, port, host, auth, and URL instances via Next.js formatUrl', () => {
    expect(
      renderHref({
        href: { pathname: '/search', search: '?q=test' },
      }),
    ).toBe('/search?q=test')
    expect(
      renderHref({
        href: { pathname: '/search', search: 'q=test', query: { ignored: 1 } },
      }),
    ).toBe('/search?q=test')
    expect(
      renderHref({
        href: {
          protocol: 'https:',
          hostname: 'example.com',
          port: '8443',
          pathname: '/docs',
          search: '?v=1',
          hash: '#top',
        },
      }),
    ).toBe('https://example.com:8443/docs?v=1#top')
    expect(
      renderHref({
        href: {
          protocol: 'http',
          auth: 'user:pass',
          host: 'example.com:8080',
          pathname: 'api',
          query: { a: '1' },
        },
      }),
    ).toBe('http://user:pass@example.com:8080/api?a=1')
    expect(
      renderHref({
        href: new URL('https://example.com:8443/docs?q=1#top'),
      }),
    ).toBe('https://example.com:8443/docs?q=1#top')
    expect(
      renderHref({
        href: '/users/[id]',
        as: { pathname: '/users/123', search: '?tab=profile', hash: 'bio' },
      }),
    ).toBe('/users/123?tab=profile#bio')
  })

  it('encodes multiple colons in auth and multiple `#` characters in search and pathname', () => {
    // Only the first `:` separates username and password; subsequent colons
    // in the password stay percent-encoded (matching Next formatUrl and WHATWG URL).
    expect(
      renderHref({
        href: {
          protocol: 'http',
          auth: 'user:p:a:s',
          host: 'example.com',
          pathname: '/docs',
        },
      }),
    ).toBe('http://user:p%3Aa%3As@example.com/docs')
    expect(
      renderHref({
        href: {
          protocol: 'http',
          auth: ':pass:2',
          host: 'example.com',
        },
      }),
    ).toBe('http://:pass%3A2@example.com')
    expect(
      renderHref({
        href: {
          protocol: 'http',
          auth: 'user%3Aname',
          host: 'example.com',
        },
      }),
    ).toBe('http://user%253Aname@example.com')
    // Escape every `#` in `search` and `pathname` while keeping the real `hash`.
    expect(
      renderHref({
        href: {
          pathname: '/search#a#b',
          search: '?q=x#y#z',
          hash: 'top#end',
        },
      }),
    ).toBe('/search%23a%23b?q=x%23y%23z#top#end')
    expect(
      renderHref({
        href: {
          pathname: '/search',
          search: 'q=one#two#three',
        },
      }),
    ).toBe('/search?q=one%23two%23three')
  })

  it('calls onClick before preventing default', () => {
    let defaultPreventedWhenHandlerRan: boolean | undefined
    const onClick = rs.fn((e: React.MouseEvent<HTMLAnchorElement>) => {
      defaultPreventedWhenHandlerRan = e.defaultPrevented
    })
    const event = makeClickEvent()

    getAnchorOnClick({ href: '/about', onClick })(event)

    expect(onClick).toHaveBeenCalledTimes(1)
    expect(defaultPreventedWhenHandlerRan).toBe(false)
    expect(event.defaultPrevented).toBe(true)
  })

  it('still runs a handler that bails when the event was already default-prevented', () => {
    const userOnClick = rs.fn()
    const mergedOnClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
      if (e.defaultPrevented) {
        return
      }
      userOnClick()
    }

    getAnchorOnClick({ href: '/about', onClick: mergedOnClick })(
      makeClickEvent(),
    )

    expect(userOnClick).toHaveBeenCalledTimes(1)
  })

  it('invokes onNavigate before recording navigation and lets it cancel linkAction', () => {
    const recorded: unknown[][] = []
    const unsubscribe = onMockCall((mock, args) => {
      if (mock.getMockName() === 'next/link::Link') {
        recorded.push(args)
      }
    })

    try {
      const onNavigateAllow = rs.fn()
      // Rendering must not leak Next-specific props onto the DOM anchor
      const html = renderMarkup(
        <MockLink
          href="/dashboard"
          onNavigate={onNavigateAllow}
          transitionTypes={['slide-in']}
        >
          Dashboard
        </MockLink>,
      )
      expect(html).toBe('<a href="/dashboard">Dashboard</a>')

      const allowEvent = makeClickEvent()
      getAnchorOnClick({ href: '/dashboard', onNavigate: onNavigateAllow })(
        allowEvent,
      )
      expect(onNavigateAllow).toHaveBeenCalledTimes(1)
      expect(allowEvent.defaultPrevented).toBe(true)
      expect(recorded).toHaveLength(1)
      expect(recorded[0][0]).toBe('/dashboard')

      const onNavigateBlock = rs.fn(
        (navEvent: { preventDefault: () => void }) => navEvent.preventDefault(),
      )
      const blockEvent = makeClickEvent()
      getAnchorOnClick({ href: '/blocked', onNavigate: onNavigateBlock })(
        blockEvent,
      )
      expect(onNavigateBlock).toHaveBeenCalledTimes(1)
      expect(blockEvent.defaultPrevented).toBe(true)
      expect(recorded).toHaveLength(1)

      // When onClick already prevented default, onNavigate and linkAction both skip
      const onNavigateAfterPrevent = rs.fn()
      getAnchorOnClick({
        href: '/skipped',
        onClick: (e: React.MouseEvent<HTMLAnchorElement>) => e.preventDefault(),
        onNavigate: onNavigateAfterPrevent,
      })(makeClickEvent())
      expect(onNavigateAfterPrevent).not.toHaveBeenCalled()
      expect(recorded).toHaveLength(1)
    } finally {
      unsubscribe()
    }
  })

  it('prevents iframe navigation but skips onNavigate for external URLs, target, download, modifier keys, and non-primary clicks', () => {
    const originalLocation = globalThis.location
    Object.defineProperty(globalThis, 'location', {
      value: {
        href: 'http://localhost:6006/iframe.html',
        origin: 'http://localhost:6006',
        protocol: 'http:',
      },
      configurable: true,
      writable: true,
    })

    try {
      const skippedCases: Array<{
        label: string
        props: Record<string, unknown>
        eventOverrides?: Record<string, unknown>
      }> = [
        {
          label: 'external https URL',
          props: { href: 'https://example.com/docs' },
        },
        { label: 'mailto scheme', props: { href: 'mailto:hello@example.com' } },
        { label: 'tel scheme', props: { href: 'tel:+123456789' } },
        {
          label: 'target=_blank prop',
          props: { href: '/about', target: '_blank' },
        },
        {
          label: 'target=_top attr',
          props: { href: '/about' },
          eventOverrides: { attrs: { target: '_top' } },
        },
        {
          label: 'download prop',
          props: { href: '/file.pdf', download: true },
        },
        {
          label: 'download attr',
          props: { href: '/file.pdf' },
          eventOverrides: { attrs: { download: '' } },
        },
        {
          label: 'ctrlKey click',
          props: { href: '/about' },
          eventOverrides: { ctrlKey: true },
        },
        {
          label: 'metaKey click',
          props: { href: '/about' },
          eventOverrides: { metaKey: true },
        },
        {
          label: 'shiftKey click',
          props: { href: '/about' },
          eventOverrides: { shiftKey: true },
        },
        {
          label: 'altKey click',
          props: { href: '/about' },
          eventOverrides: { altKey: true },
        },
        {
          label: 'middle mouse button',
          props: { href: '/about' },
          eventOverrides: { button: 1, nativeEvent: { which: 2 } },
        },
        {
          label: 'right mouse button',
          props: { href: '/about' },
          eventOverrides: { button: 2, nativeEvent: { which: 3 } },
        },
      ]

      for (const { props, eventOverrides } of skippedCases) {
        const onNavigate = rs.fn()
        const event = makeClickEvent(eventOverrides)
        getAnchorOnClick({ ...props, onNavigate })(event)
        // Always prevent Storybook iframe navigation
        expect(event.defaultPrevented).toBe(true)
        expect(onNavigate).not.toHaveBeenCalled()
      }

      // Same-origin absolute URL and target="_self" ARE client navigations
      for (const props of [
        { href: 'http://localhost:6006/same-origin' },
        { href: '/about', target: '_self' },
      ]) {
        const onNavigate = rs.fn()
        const event = makeClickEvent()
        getAnchorOnClick({ ...props, onNavigate })(event)
        expect(event.defaultPrevented).toBe(true)
        expect(onNavigate).toHaveBeenCalledTimes(1)
      }
    } finally {
      if (originalLocation === undefined) {
        delete (globalThis as { location?: Location }).location
      } else {
        Object.defineProperty(globalThis, 'location', {
          value: originalLocation,
          configurable: true,
          writable: true,
        })
      }
    }
  })

  it('supports legacyBehavior with passHref and child onClick', () => {
    const childClick = rs.fn()
    const html = renderMarkup(
      <MockLink href="/legacy" legacyBehavior passHref>
        <a className="custom">Legacy</a>
      </MockLink>,
    )
    expect(html).toBe('<a class="custom" href="/legacy">Legacy</a>')

    const event = makeClickEvent()
    const cloned = (MockLink as any).render(
      {
        href: '/legacy',
        legacyBehavior: true,
        passHref: true,
        children: <a onClick={childClick}>Legacy</a>,
      },
      null,
    )
    cloned.props.onClick(event)

    expect(childClick).toHaveBeenCalledTimes(1)
    expect(event.defaultPrevented).toBe(true)

    // Next.js 16 wraps string/number legacyBehavior children in an `<a>` element
    expect(
      renderMarkup(
        <MockLink href="/legacy-text" legacyBehavior>
          Legacy text
        </MockLink>,
      ),
    ).toBe('<a href="/legacy-text">Legacy text</a>')
  })

  describe('trailingSlash', () => {
    it('appends a trailing slash when `trailingSlash` is enabled', () => {
      process.env.__NEXT_TRAILING_SLASH = 'true'

      expect(renderHref({ href: '/about' })).toBe('/about/')
      expect(renderHref({ href: '/users/[id]', as: '/users/123' })).toBe(
        '/users/123/',
      )
      expect(renderHref({ href: { pathname: '/about' } })).toBe('/about/')
    })

    it('keeps the slash before the query and hash', () => {
      process.env.__NEXT_TRAILING_SLASH = 'true'

      expect(renderHref({ href: '/about?ref=nav' })).toBe('/about/?ref=nav')
      expect(renderHref({ href: '/about#team' })).toBe('/about/#team')
      expect(renderHref({ href: '/about?ref=nav#team' })).toBe(
        '/about/?ref=nav#team',
      )
    })

    it('does not append a slash to a path that looks like a file', () => {
      process.env.__NEXT_TRAILING_SLASH = 'true'

      expect(renderHref({ href: '/logo.png' })).toBe('/logo.png')
      expect(renderHref({ href: '/logo.png/' })).toBe('/logo.png')
      expect(renderHref({ href: '/.well-known' })).toBe('/.well-known')
      expect(renderHref({ href: '/a/file.' })).toBe('/a/file./')
      expect(renderHref({ href: `/${'.'.repeat(500)}` })).toBe(
        `/${'.'.repeat(500)}`,
      )
    })

    it('does not touch the root path or double up an existing slash', () => {
      process.env.__NEXT_TRAILING_SLASH = 'true'

      expect(renderHref({ href: '/' })).toBe('/')
      expect(renderHref({ href: '/about/' })).toBe('/about/')
    })

    it('strips a trailing slash when `trailingSlash` is disabled', () => {
      expect(renderHref({ href: '/about/' })).toBe('/about')
      expect(renderHref({ href: '/' })).toBe('/')
    })

    it('is a no-op when `skipTrailingSlashRedirect` is enabled', () => {
      process.env.__NEXT_TRAILING_SLASH = 'true'
      process.env.__NEXT_MANUAL_TRAILING_SLASH = 'true'

      expect(renderHref({ href: '/about' })).toBe('/about')
      expect(renderHref({ href: '/about/' })).toBe('/about/')
    })

    it('leaves hrefs that are not absolute paths alone', () => {
      process.env.__NEXT_TRAILING_SLASH = 'true'

      expect(renderHref({ href: 'https://example.com/about' })).toBe(
        'https://example.com/about',
      )
      expect(
        renderHref({
          href: {
            protocol: 'https:',
            hostname: 'example.com',
            pathname: '/about',
          },
        }),
      ).toBe('https://example.com/about')
      expect(renderHref({ href: '#section' })).toBe('#section')
    })
  })

  describe('basePath', () => {
    it('matches Next 16.4 App Router basePath prefixing, protocol-relative paths, manualClientBasePath, and segment boundaries', () => {
      process.env.__NEXT_ROUTER_BASEPATH = '/docs'

      expect(renderHref({ href: '/about' })).toBe('/docs/about')
      expect(renderHref({ href: '/about?tab=1#top' })).toBe(
        '/docs/about?tab=1#top',
      )
      expect(renderHref({ href: '/' })).toBe('/docs')
      // Next 16.4 `isAbsoluteUrl` checks RFC 3986 scheme only, so `//b.test/page`
      // is prefixed by `addBasePath` when `manualClientBasePath` is off.
      expect(renderHref({ href: '//b.test/page' })).toBe('/docs//b.test/page')
      expect(renderHref({ href: 'https://example.com/about' })).toBe(
        'https://example.com/about',
      )

      const originalLocation = globalThis.location
      Object.defineProperty(globalThis, 'location', {
        value: {
          href: 'http://localhost:6006/iframe.html',
          origin: 'http://localhost:6006',
          protocol: 'http:',
        },
        configurable: true,
        writable: true,
      })

      try {
        // Internal relative `/about`, protocol-relative `//b.test/page`, and
        // same-origin `/docs` or `/docs/page` trigger onNavigate
        for (const href of [
          '/about',
          '//b.test/page',
          'http://localhost:6006/docs',
          'http://localhost:6006/docs/page',
        ]) {
          const onNavigate = rs.fn()
          const event = makeClickEvent()
          getAnchorOnClick({ href, onNavigate })(event)
          expect(event.defaultPrevented).toBe(true)
          expect(onNavigate).toHaveBeenCalledTimes(1)
        }

        // Same-origin absolute `/docs2` and `/about` outside basePath MUST NOT match `/docs`
        for (const href of [
          'http://localhost:6006/docs2',
          'http://localhost:6006/about',
        ]) {
          const onNavigate = rs.fn()
          const event = makeClickEvent()
          getAnchorOnClick({ href, onNavigate })(event)
          expect(event.defaultPrevented).toBe(true)
          expect(onNavigate).not.toHaveBeenCalled()
        }

        // Manual client basePath mode: no auto-prefix; Next 16.4 `isLocalURL`
        // treats non-scheme relative `/docs2` as local (fires onNavigate),
        // while same-origin absolute `http://localhost:6006/docs2` is rejected.
        process.env.__NEXT_MANUAL_CLIENT_BASE_PATH = 'true'
        expect(renderHref({ href: '/docs/page' })).toBe('/docs/page')
        expect(renderHref({ href: '/docs2' })).toBe('/docs2')

        for (const href of ['/docs/page', '/docs2']) {
          const onNavigateManual = rs.fn()
          const event = makeClickEvent()
          getAnchorOnClick({ href, onNavigate: onNavigateManual })(event)
          expect(event.defaultPrevented).toBe(true)
          expect(onNavigateManual).toHaveBeenCalledTimes(1)
        }

        const onNavigateAbsOutside = rs.fn()
        const outsideEvent = makeClickEvent()
        getAnchorOnClick({
          href: 'http://localhost:6006/docs2',
          onNavigate: onNavigateAbsOutside,
        })(outsideEvent)
        expect(outsideEvent.defaultPrevented).toBe(true)
        expect(onNavigateAbsOutside).not.toHaveBeenCalled()
      } finally {
        if (originalLocation === undefined) {
          delete (globalThis as { location?: Location }).location
        } else {
          Object.defineProperty(globalThis, 'location', {
            value: originalLocation,
            configurable: true,
            writable: true,
          })
        }
      }
    })
  })
})
