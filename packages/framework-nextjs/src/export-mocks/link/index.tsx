// Port: @storybook/nextjs-vite/src/export-mocks/link/index.tsx
import React from 'react'
import { fn } from 'storybook/test'

const linkAction = fn().mockName('next/link::Link')

const SLASHED_PROTOCOLS_RE = /https?|ftp|gopher|file/
const ABSOLUTE_SCHEME_RE = /^[a-zA-Z][a-zA-Z\d+\-.]*:/

function stringifyQueryParam(value: unknown): string {
  if (
    typeof value === 'string' ||
    (typeof value === 'number' && !Number.isNaN(value)) ||
    typeof value === 'boolean'
  ) {
    return String(value)
  }
  return ''
}

function queryToSearchParams(query: Record<string, unknown>): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        params.append(key, stringifyQueryParam(item))
      }
    } else {
      params.append(key, stringifyQueryParam(value))
    }
  }
  return params.toString()
}

/**
 * Formats a `UrlObject` or `URL` instance consistently with Next.js's
 * `formatUrl`, without importing internal `next/dist/shared/lib/router/utils/format-url`.
 */
function formatUrlObject(urlObj: Record<string, any> | URL): string {
  if (urlObj instanceof URL) {
    return urlObj.href
  }

  const { hostname } = urlObj
  let auth = urlObj.auth
  let protocol = urlObj.protocol || ''
  let pathname = urlObj.pathname || ''
  let hash = urlObj.hash || ''
  let query = urlObj.query || ''
  let host: string | false = false

  if (auth) {
    const rawAuth = String(auth)
    const colonIndex = rawAuth.indexOf(':')
    auth =
      colonIndex === -1
        ? `${encodeURIComponent(rawAuth)}@`
        : `${encodeURIComponent(rawAuth.slice(0, colonIndex))}:${encodeURIComponent(rawAuth.slice(colonIndex + 1))}@`
  } else {
    auth = ''
  }

  if (urlObj.host) {
    host = auth + urlObj.host
  } else if (hostname) {
    host = auth + (~hostname.indexOf(':') ? `[${hostname}]` : hostname)
    if (urlObj.port) {
      host += `:${urlObj.port}`
    }
  }

  if (query && typeof query === 'object') {
    query = queryToSearchParams(query)
  }

  let search = urlObj.search || (query && `?${query}`) || ''
  if (protocol && !protocol.endsWith(':')) protocol += ':'

  if (
    urlObj.slashes ||
    ((!protocol || SLASHED_PROTOCOLS_RE.test(protocol)) && host !== false)
  ) {
    host = `//${host || ''}`
    if (pathname && pathname[0] !== '/') pathname = `/${pathname}`
  } else if (!host) {
    host = ''
  }

  if (hash && hash[0] !== '#') hash = `#${hash}`
  if (search && search[0] !== '?') search = `?${search}`

  pathname = pathname.replace(/[?#]/g, encodeURIComponent)
  search = search.replace(/#/g, '%23')

  return `${protocol}${host}${pathname}${search}${hash}`
}

/*
 * Mirrors next/dist/client/normalize-trailing-slash, which the real <Link> applies to
 * every href it renders. Both flags come from Next's own getDefineEnv: __NEXT_TRAILING_SLASH
 * is `trailingSlash` and __NEXT_MANUAL_TRAILING_SLASH is `skipTrailingSlashRedirect`.
 */
const removeTrailingSlash = (route: string) =>
  route.endsWith('/') && route.length > 1 ? route.slice(0, -1) : route

const parsePath = (path: string) => {
  const hashIndex = path.indexOf('#')
  const queryIndex = path.indexOf('?')
  const hasQuery = queryIndex > -1 && (hashIndex < 0 || queryIndex < hashIndex)

  if (hasQuery || hashIndex > -1) {
    return {
      pathname: path.substring(0, hasQuery ? queryIndex : hashIndex),
      query: hasQuery
        ? path.substring(queryIndex, hashIndex > -1 ? hashIndex : undefined)
        : '',
      hash: hashIndex > -1 ? path.slice(hashIndex) : '',
    }
  }

  return { pathname: path, query: '', hash: '' }
}

const hasFileExtension = (pathname: string) => {
  const trimmed = removeTrailingSlash(pathname)
  const lastSegment = trimmed.slice(trimmed.lastIndexOf('/') + 1)
  const dotIndex = lastSegment.indexOf('.')
  return dotIndex !== -1 && dotIndex < lastSegment.length - 1
}

const normalizePathTrailingSlash = (path: string) => {
  if (!path.startsWith('/') || process.env.__NEXT_MANUAL_TRAILING_SLASH) {
    return path
  }

  const { pathname, query, hash } = parsePath(path)

  if (process.env.__NEXT_TRAILING_SLASH) {
    if (hasFileExtension(pathname)) {
      return `${removeTrailingSlash(pathname)}${query}${hash}`
    }
    return `${pathname.endsWith('/') ? pathname : `${pathname}/`}${query}${hash}`
  }

  return `${removeTrailingSlash(pathname)}${query}${hash}`
}

// Mirrors `next/dist/shared/lib/utils.js:isAbsoluteUrl` (RFC 3986 scheme only;
// protocol-relative `//host/path` is NOT treated as absolute by Next.js).
const isAbsoluteUrl = (url: string) => ABSOLUTE_SCHEME_RE.test(url)

const getBasePath = () =>
  (process.env.__NEXT_ROUTER_BASEPATH || '').replace(/\/+$/, '')

const addPathPrefix = (path: string, prefix: string) => {
  if (!path.startsWith('/') || !prefix) {
    return path
  }
  const { pathname, query, hash } = parsePath(path)
  return `${prefix}${pathname}${query}${hash}`
}

/**
 * Mirrors `next/dist/shared/lib/router/utils/path-has-prefix` +
 * `next/dist/client/has-base-path`: enforces a full path segment boundary so
 * `/docs2` does not falsely match `basePath = '/docs'`.
 */
const hasBasePath = (path: string) => {
  const basePath = getBasePath()
  if (!basePath) return true
  const { pathname } = parsePath(path)
  return pathname === basePath || pathname.startsWith(`${basePath}/`)
}

/**
 * Mirrors `next/dist/client/add-base-path`: prepends `__NEXT_ROUTER_BASEPATH`
 * to relative root paths unless `__NEXT_MANUAL_CLIENT_BASE_PATH` is set, then
 * applies trailing-slash normalization.
 */
const addBasePath = (path: string) => {
  if (isAbsoluteUrl(path)) {
    return path
  }
  const prefixed = process.env.__NEXT_MANUAL_CLIENT_BASE_PATH
    ? path
    : addPathPrefix(path, getBasePath())
  return normalizePathTrailingSlash(prefixed)
}

/**
 * Mirrors `next/dist/shared/lib/router/utils/is-local-url.js:isLocalURL`:
 * non-scheme URLs (including relative paths under `manualClientBasePath` and
 * protocol-relative paths) are treated as local; scheme-prefixed HTTP(S) URLs
 * must match both origin and `basePath` segment boundary.
 */
function isLocalHref(href: unknown): boolean {
  if (typeof href !== 'string') return false
  if (!isAbsoluteUrl(href)) return true

  // Non-HTTP(S) schemes (mailto:, tel:, javascript:, etc.) are never SPA navs.
  if (!/^https?:/i.test(href)) {
    return false
  }

  const loc = globalThis.location
  if (!loc?.href || !/^https?:$/i.test(loc.protocol)) {
    return false
  }

  try {
    const resolved = new URL(href, loc.href)
    return resolved.origin === loc.origin && hasBasePath(resolved.pathname)
  } catch {
    return false
  }
}

/**
 * Mirrors Next.js's `linkClicked` client-navigation filter
 * (`next/dist/client/app-dir/link.js`): `onNavigate` only fires for
 * unmodified primary-button clicks on local destinations without `download`
 * or a non-`_self` `target`.
 */
function shouldTriggerClientNavigation(
  e: React.MouseEvent<HTMLAnchorElement>,
  href: unknown,
  restProps: Record<string, unknown>,
): boolean {
  const targetAttr =
    (typeof e.currentTarget?.getAttribute === 'function'
      ? e.currentTarget.getAttribute('target')
      : undefined) ??
    (typeof restProps.target === 'string' ? restProps.target : undefined)

  if (targetAttr && targetAttr !== '_self') {
    return false
  }

  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
    return false
  }

  if (
    (typeof e.button === 'number' && e.button !== 0) ||
    e.nativeEvent?.which === 2
  ) {
    return false
  }

  const hasDownload =
    Boolean(restProps.download) ||
    (typeof e.currentTarget?.hasAttribute === 'function' &&
      e.currentTarget.hasAttribute('download'))
  if (hasDownload) {
    return false
  }

  return isLocalHref(href)
}

const MockLink = React.forwardRef<HTMLAnchorElement, any>(function MockLink(
  {
    href,
    as,
    replace,
    scroll,
    shallow,
    prefetch,
    passHref,
    legacyBehavior,
    locale,
    onClick,
    onNavigate,
    transitionTypes: _transitionTypes,
    children,
    ...rest
  },
  ref,
) {
  const resolvedHref = as ?? href
  const rawHref =
    typeof resolvedHref === 'object' && resolvedHref !== null
      ? formatUrlObject(resolvedHref)
      : resolvedHref
  const hrefString =
    typeof rawHref === 'string' ? addBasePath(rawHref) : rawHref

  const navigate = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.defaultPrevented) {
      return
    }
    // Always prevent actual iframe navigation in Storybook preview.
    e.preventDefault()

    if (!shouldTriggerClientNavigation(e, rawHref, rest)) {
      return
    }

    if (typeof onNavigate === 'function') {
      let isDefaultPrevented = false
      onNavigate({
        preventDefault: () => {
          isDefaultPrevented = true
        },
      })
      if (isDefaultPrevented) {
        return
      }
    }
    linkAction(hrefString, { replace, scroll, shallow, prefetch, locale })
  }

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e)
    navigate(e)
  }

  if (legacyBehavior) {
    const child =
      typeof children === 'string' || typeof children === 'number'
        ? React.createElement('a', null, children)
        : (React.Children.only(children) as React.ReactElement<any>)
    const childProps: Record<string, any> = {
      ref,
      onClick: (e: React.MouseEvent<HTMLAnchorElement>) => {
        if (child.props && typeof child.props.onClick === 'function') {
          child.props.onClick(e)
        }
        navigate(e)
      },
      ...rest,
    }

    if (passHref || (child.type === 'a' && !('href' in (child.props || {})))) {
      childProps.href = hrefString
    }

    return React.cloneElement(child, childProps)
  }

  return (
    <a ref={ref} href={hrefString} onClick={handleClick} {...rest}>
      {children}
    </a>
  )
})

MockLink.displayName = 'NextLink'

export default MockLink
export { MockLink as Link }

export const useLinkStatus = fn((): { pending: boolean } => ({
  pending: false,
})).mockName('next/link::useLinkStatus')
