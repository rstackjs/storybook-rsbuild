import { expect, type Page, test } from '@playwright/test'
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { promisify } from 'node:util'
import { sandboxes } from '../sandboxes'
import { previewFrame, waitForPreviewReady } from '../utils/assertions'
import { launchSandbox } from '../utils/sandboxProcess'

const execFileAsync = promisify(execFile)

const sandbox = sandboxes.find((entry) => entry.name === 'nextjs')

if (!sandbox) {
  throw new Error('Sandbox definition not found: nextjs')
}

const STATIC_MIME_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

async function startStaticServer(rootDir: string): Promise<{
  url: string
  close: () => Promise<void>
}> {
  const server = http.createServer((req, res) => {
    const reqPath = (req.url ?? '/').split('?')[0] || '/'
    const relPath = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '')
    const filePath = path.resolve(rootDir, relPath)
    if (!filePath.startsWith(path.resolve(rootDir))) {
      res.statusCode = 403
      res.end('Forbidden')
      return
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.statusCode = 404
      res.end('Not found')
      return
    }
    const ext = path.extname(filePath).toLowerCase()
    res.setHeader(
      'Content-Type',
      STATIC_MIME_TYPES[ext] ?? 'application/octet-stream',
    )
    fs.createReadStream(filePath).pipe(res)
  })

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address() as AddressInfo

  return {
    url: `http://127.0.0.1:${address.port}/`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()))
      }),
  }
}

test.describe(sandbox.name, () => {
  let server: Awaited<ReturnType<typeof launchSandbox>>

  async function openStory(
    page: Page,
    storyId: string,
    { viewMode = 'story' }: { viewMode?: 'story' | 'docs' } = {},
  ) {
    // Use 'domcontentloaded' instead of 'networkidle' to avoid flakiness
    // with HMR/WebSocket and Storybook open-service connections.
    await page.goto(`${server.url}?path=/${viewMode}/${storyId}`, {
      waitUntil: 'domcontentloaded',
    })
    return waitForPreviewReady(page)
  }

  test.beforeAll(async () => {
    server = await launchSandbox(sandbox)
  })

  test.afterAll(async () => {
    await server?.stop()
  })

  test('renders next/image with a local asset', async ({ page }) => {
    const frame = await openStory(page, 'stories-image--default')
    const img = frame.getByRole('img', { name: 'Vercel Logo' })
    await expect(img).toBeVisible()
    // next-image-mock's defaultLoader strips the origin for relative srcs and
    // appends width/quality search params.
    await expect(img).toHaveAttribute('src', /\/vercel\.svg\?w=\d+&q=\d+/)
  })

  test('renders next/image with a remote URL via the mocked image loader', async ({
    page,
  }) => {
    // Intercept the external URL so the test stays hermetic (and still
    // exercises the absolute-URL code path in `loaders/next-image-mock.js`).
    const onePxPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      'base64',
    )
    await page.route(
      'https://storybook.js.org/images/placeholders/50x50.png**',
      (route) =>
        route.fulfill({
          status: 200,
          contentType: 'image/png',
          body: onePxPng,
        }),
    )

    const frame = await openStory(page, 'stories-image--with-remote-image')
    const img = frame.getByRole('img', { name: 'Placeholder' })
    await expect(img).toBeVisible()
    // For http(s) srcs the mock loader preserves the origin and adds ?w=&q=.
    await expect(img).toHaveAttribute(
      'src',
      /^https:\/\/storybook\.js\.org\/images\/placeholders\/50x50\.png\?w=\d+&q=\d+$/,
    )
  })

  test('renders next/image with fill layout inside a sized parent', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-image--filled-parent')
    const img = frame.getByRole('img', { name: 'Vercel Logo' })
    await expect(img).toBeVisible()
    await expect(img).toHaveCSS('position', 'absolute')
  })

  test('next/image reads per-story parameters.nextjs.image via the shared context', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-image--with-story-params')
    const img = frame.getByRole('img', { name: 'Vercel Logo' })
    await expect(img).toBeVisible()
    await expect(img).toHaveAttribute('loading', 'eager')
  })

  test('static image import resolves to StaticImageData with real dimensions', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-image--static-import')
    const img = frame.getByRole('img', { name: 'Static Import' })
    await expect(img).toBeVisible()
    await expect(img).toHaveAttribute('width', '96')
    await expect(img).toHaveAttribute('height', '64')
  })

  test('static image ?url and ?inline queries remain plain strings while bare import yields StaticImageData', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-image--static-asset-queries')
    await expect(frame.getByTestId('plain-image-type')).toHaveText('object')
    await expect(frame.getByTestId('plain-image-dims')).toHaveText('96x64')
    await expect(frame.getByTestId('url-query-type')).toHaveText('string')
    await expect(frame.getByTestId('url-query-value')).toContainText('.png')
    await expect(frame.getByTestId('inline-query-value')).toContainText(
      'data:image/png;base64,',
    )
  })

  test('next/legacy/image renders via the mock without a /_next/image request', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-imagelegacy--default')
    const img = frame.getByRole('img', { name: 'Legacy Static' })
    await expect(img).toBeVisible()
    await expect(img).toHaveAttribute('src', /\?w=\d+&q=\d+/)
    const src = await img.getAttribute('src')
    expect(src).not.toContain('/_next/image')
  })

  test('next/font applies a Google font className', async ({ page }) => {
    const frame = await openStory(page, 'stories-font--inter-font')
    const heading = frame.getByRole('heading', { name: 'Inter (Google Font)' })
    await expect(heading).toBeVisible()

    const wrapper = heading.locator('..')
    const className = await wrapper.getAttribute('class')
    expect(className).toMatch(/inter-normal/)
  })

  test('next/font exposes a CSS variable that resolves to the font family', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-font--css-variable')
    const heading = frame.getByRole('heading', {
      name: 'Roboto Mono via CSS variable',
    })
    await expect(heading).toBeVisible()

    const container = heading.locator('..')
    await expect(container).toHaveCSS(
      'font-family',
      /(Roboto[_\s]?Mono|__Roboto_Mono)/,
    )
  })

  test('next/font/local emits the font asset and loads with HTTP 200 in dev', async ({
    page,
  }) => {
    const fontResponses: Array<{ url: string; status: number }> = []
    page.on('response', (res) => {
      if (/test-local-font\.[a-f0-9]+\.woff(\?|$)/.test(res.url())) {
        fontResponses.push({ url: res.url(), status: res.status() })
      }
    })

    const frame = await openStory(page, 'stories-localfont--default')
    const probe = frame.getByTestId('local-font-probe')
    await expect(probe).toBeVisible()
    await expect(frame.getByTestId('local-font-var-probe')).toBeVisible()

    await expect.poll(() => fontResponses.length).toBeGreaterThan(0)
    for (const entry of fontResponses) {
      expect(entry.status).toBe(200)
    }

    const loadedFonts = await frame.locator('html').evaluate(async () => {
      await document.fonts.ready
      return Array.from(document.fonts).filter((f) => f.status === 'loaded')
        .length
    })
    expect(loadedFonts).toBeGreaterThan(0)
  })

  test('next/link mock renders hrefs, supports as/legacyBehavior, and prevents iframe navigation', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-link--default')
    await expect(
      frame.getByRole('link', { name: 'Normal Link' }),
    ).toHaveAttribute('href', '/')
    await expect(
      frame.getByRole('link', { name: 'With URL Object' }),
    ).toHaveAttribute('href', /\/with-url-object\?name=test/)
    await expect(
      frame.getByRole('link', { name: 'Replace the URL instead of push' }),
    ).toHaveAttribute('href', '/replace-url')
    await expect(frame.getByTestId('as-link')).toHaveAttribute(
      'href',
      '/pretty/1',
    )
    await expect(frame.getByTestId('legacy-link')).toHaveAttribute(
      'href',
      '/legacy-target',
    )

    let didNavigate = false
    page.on('framenavigated', (navigatedFrame) => {
      if (
        navigatedFrame.url().includes('iframe.html') ||
        navigatedFrame.url().includes('/about') ||
        navigatedFrame.url().includes('/legacy-target')
      ) {
        didNavigate = true
      }
    })

    await frame.getByTestId('about-link').click()
    await expect(frame.getByTestId('link-click-count')).toHaveText('clicks: 1')

    await frame.getByTestId('legacy-link').click()
    await expect(frame.getByTestId('link-click-count')).toHaveText('clicks: 2')
    expect(didNavigate).toBe(false)
  })

  test('next/link useLinkStatus reflects default and mocked pending state', async ({
    page,
  }) => {
    const idleFrame = await openStory(page, 'stories-link--default-link-status')
    await expect(idleFrame.getByTestId('link-status')).toHaveText('Idle')

    const pendingFrame = await openStory(
      page,
      'stories-link--pending-link-status',
    )
    await expect(pendingFrame.getByTestId('link-status')).toHaveText('Pending')
  })

  test('next/navigation hooks reflect the configured parameters', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-navigation--default')
    await expect(frame.getByText('pathname: /hello')).toBeVisible()
    await expect(frame.getByText('bfcacheId: _b_0_')).toBeVisible()
    await expect(frame.getByText('foo: bar')).toBeVisible()

    const forwardBtn = frame.getByRole('button', { name: 'Go forward' })
    await expect(forwardBtn).toBeVisible()
    await forwardBtn.click()
  })

  test('next/navigation respects selected layout segments parameter', async ({
    page,
  }) => {
    const frame = await openStory(
      page,
      'stories-navigation--with-segment-defined',
    )
    await expect(frame.getByText('segments: dashboard,settings')).toBeVisible()
  })

  test('App Router isolation provides multi-value query/params/bfcacheId without mounting Pages Router', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-routerisolation--app-router')
    await expect(frame.getByTestId('app-pathname')).toHaveText('/products/42')
    await expect(frame.getByTestId('app-tags')).toHaveText('a,b')
    await expect(frame.getByTestId('app-param-id')).toHaveText('42')
    await expect(frame.getByTestId('app-bfcache-id')).toHaveText('_b_0_')
    await expect(frame.getByTestId('pages-router-error')).toContainText(
      'NextRouter was not mounted',
    )
  })

  test('Pages Router isolation mounts next/router and leaves next/navigation unmounted', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-routerisolation--pages-router')
    await expect(frame.getByTestId('pages-pathname')).toHaveText('/legacy')
    await expect(frame.getByTestId('pages-tab')).toHaveText('info')
    await expect(frame.getByTestId('app-router-error')).toContainText(
      'invariant expected app router to be mounted',
    )
  })

  test('next/headers and next/cache export mocks work in the browser preview', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-nextmocks--default')
    await expect(frame.getByTestId('next-mocks-probe')).toBeVisible()
    await expect(frame.getByTestId('headers-probe')).toHaveText(
      'header: hello-header',
    )
    await expect(frame.getByTestId('cookies-probe')).toHaveText(
      'cookie: hello-cookie',
    )
    await expect(frame.getByTestId('draftmode-probe')).toHaveText(
      'draftMode: true',
    )
    await expect(frame.getByTestId('cache-probe')).toHaveText('cached: 42')
    await expect(frame.getByTestId('revalidate-probe')).toHaveText(
      'revalidated: /products',
    )
    await expect(frame.getByTestId('io-probe')).toHaveText('io: ok')
  })

  test('next/head updates the iframe document.title', async ({ page }) => {
    const frame = await openStory(page, 'stories-head--default')
    await expect
      .poll(async () => frame.locator('html').evaluate(() => document.title))
      .toBe('Next.js Head Title')
  })

  test('styled-jsx applies scoped styles', async ({ page }) => {
    const frame = await openStory(page, 'stories-styledjsx--default')
    const paragraph = frame
      .locator('main.main p')
      .getByText('This is styled using Styled JSX')
    await expect(paragraph).toBeVisible()
    await expect(paragraph).toHaveCSS('color', 'rgb(255, 71, 133)')
  })

  test("'use client' component remains interactive", async ({ page }) => {
    const frame = await openStory(page, 'stories-counter--default')
    await expect(
      frame.getByRole('heading', { name: 'Counter: 0' }),
    ).toBeVisible()

    await frame.getByRole('button', { name: '+1' }).click()
    await expect(
      frame.getByRole('heading', { name: 'Counter: 1' }),
    ).toBeVisible()

    await frame.getByRole('button', { name: '-1' }).click()
    await frame.getByRole('button', { name: '-1' }).click()
    await expect(
      frame.getByRole('heading', { name: 'Counter: -1' }),
    ).toBeVisible()
  })

  test('Node.js polyfills (querystring, buffer) are wired through global fallback', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-polyfill--node-polyfills')
    const out = frame.getByTestId('polyfill-output')
    await expect(out).toBeVisible()
    const text = await out.textContent()
    expect(text).toContain('"a":"1"')
    expect(text).toContain('"b":"2"')
    expect(text).toContain('"encoded":"aGk="')
    expect(text).toContain('"provided":"aGk="')
  })

  test('global CSS import applies styles to story content', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-globalcss--default')
    const probe = frame.getByTestId('global-css-probe')
    await expect(probe).toBeVisible()
    await expect(probe).toHaveCSS('color', 'rgb(255, 71, 133)')
  })

  test('CSS Modules generate hashed class names and apply scoped styles', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-cssmodules--default')
    const probe = frame.getByTestId('css-modules-probe')
    await expect(probe).toBeVisible()
    const className = await frame
      .getByTestId('css-modules-classname')
      .textContent()
    expect(className).not.toBe('card')
    expect(className).toMatch(/card/)
    await expect(probe).toHaveCSS('border-color', 'rgb(0, 128, 0)')
  })

  test('next/dynamic resolves the lazy chunk and swaps out the placeholder', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-dynamic--default')
    const loaded = frame.getByTestId('dynamic-loaded')
    await expect(loaded).toBeVisible()
    await expect(loaded).toHaveText('Lazy chunk loaded')
  })

  test('barrel imports (lucide-react) render cleanly when listed in optimizePackageImports', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-optimizedimports--default')
    await expect(frame.getByTestId('optimized-imports-probe')).toBeVisible()
    await expect(frame.getByTestId('icon-heart')).toBeVisible()
    await expect(frame.getByTestId('icon-star')).toBeVisible()
  })

  test('node_modules JS package with JSX compiles via transpilePackages', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-transpilepackages--default')
    const badge = frame.getByTestId('transpiled-badge')
    await expect(badge).toBeVisible()
    await expect(badge).toHaveText('from node_modules dep')
  })

  test('MDX docs page renders through addon-docs', async ({ page }) => {
    const frame = await openStory(page, 'stories-documentation--docs', {
      viewMode: 'docs',
    })
    await expect(frame.getByTestId('mdx-probe')).toBeVisible()
  })

  test('react-docgen populates the autodocs props table via composed storybook-react-rsbuild', async ({
    page,
  }) => {
    const frame = await openStory(page, 'example-button--docs', {
      viewMode: 'docs',
    })
    const argsTable = frame.locator('table.docblock-argstable')
    await expect(argsTable).toBeVisible()
    await expect(argsTable).toContainText(
      'Is this the principal call to action on the page?',
    )
    await expect(argsTable).toContainText('How large should the button be?')
    await expect(argsTable).toContainText('Button contents')
  })

  test('next/image with placeholder=blur paints the blurDataURL while loading', async ({
    page,
  }) => {
    const onePxPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      'base64',
    )
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('**/blur-target.png**', async (route) => {
      await held
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: onePxPng,
      })
    })

    const frame = await openStory(page, 'stories-image--with-blur-placeholder')
    const img = frame.getByRole('img', { name: 'Blur Probe' })
    await expect(img).toBeVisible()

    const loadingStyle = await img.getAttribute('style')
    expect(loadingStyle).toMatch(/background-image:\s*url\(["']?data:image\//i)
    expect(loadingStyle).toContain('iVBORw0KGgo')

    release()
  })

  test('next/image with priority + sizes emits a sized srcset', async ({
    page,
  }) => {
    const frame = await openStory(
      page,
      'stories-image--with-priority-and-sizes',
    )
    const img = frame.getByRole('img', { name: 'Vercel Logo' })
    await expect(img).toBeVisible()
    await expect(img).toHaveAttribute('sizes', /max-width: 768px/)
    await expect(img).toHaveAttribute('srcset', /\?w=\d+&q=\d+/)
  })

  test('next/navigation route params surface through useParams', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-navigation--with-route-params')
    await expect(frame.getByText('address: 0xdeadbeef')).toBeVisible()
  })

  test('next/navigation object route params render without crashing the tree', async ({
    page,
  }) => {
    const frame = await openStory(
      page,
      'stories-navigation--with-object-route-params',
    )
    await expect(frame.getByText('address: 0xdeadbeef')).toBeVisible()
  })

  test('next/navigation push override from the navigation parameter is wired', async ({
    page,
  }) => {
    const frame = await openStory(
      page,
      'stories-navigation--with-navigation-override',
    )
    await frame.getByRole('button', { name: 'Push HTML' }).click()
    await expect(frame.getByText('pushed-arg: /push-html')).toBeVisible()
  })

  test('@rsbuild/plugin-svgr transforms .svg imports into React components', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-svgricon--default')
    const icon = frame.getByTestId('svgr-icon')
    await expect(icon).toBeVisible()
    expect(await icon.evaluate((el) => el.tagName.toLowerCase())).toBe('svg')
  })

  test('user-defined resolve.alias in rsbuildFinal resolves cleanly', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-useralias--default')
    const probe = frame.getByTestId('user-alias-probe')
    await expect(probe).toBeVisible()
    await expect(probe).toHaveText('resolved via @user-alias/probe')
  })

  test('source.define in rsbuildFinal and next.config.ts env reach story runtime', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-userdefine--default')
    await expect(frame.getByTestId('user-define-probe')).toHaveText(
      'user-define-value',
    )
    await expect(frame.getByTestId('next-config-env-probe')).toHaveText(
      'from-next-config',
    )
  })

  test('tools.rspack resolve.fallback maps a non-builtin module to empty', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-userfallback--default')
    const probe = frame.getByTestId('user-fallback-probe')
    await expect(probe).toBeVisible()
    await expect(probe).toHaveText(/resolved to empty module/)
  })

  test('root-absolute url() in CSS builds and passes through as a runtime URL', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-cssabsoluteurl--default')
    const probe = frame.getByTestId('css-abs-url-probe')
    await expect(probe).toBeVisible()
    await expect(probe).toHaveCSS('background-image', /url\(.*vercel\.svg.*\)/)
  })

  test('data: URL in a CSS custom property survives the css-loader passthrough', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-cssexternalurl--default')
    const probe = frame.getByTestId('css-ext-url-probe')
    await expect(probe).toBeVisible()
    await expect(probe).toHaveCSS(
      'background-image',
      /url\(["']?data:image\/svg\+xml/,
    )
  })

  test('TS re-export barrel package renders cleanly when listed in optimizePackageImports', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-optimizedimports--ts-barrel')
    await expect(frame.getByTestId('barrel-ts-badge')).toHaveText('ok')
  })

  test('Tailwind utilities are expanded by the PostCSS pipeline', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-tailwind--default')
    const probe = frame.getByTestId('tw-probe')
    await expect(probe).toBeVisible()
    await expect(probe).toHaveCSS('color', 'rgb(255, 71, 133)')
    await expect(probe).toHaveCSS('font-weight', '700')
  })

  test('SCSS modules compile via @rsbuild/plugin-sass and apply scoped styles', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-scss--default')
    const probe = frame.getByTestId('scss-probe')
    await expect(probe).toBeVisible()
    await expect(probe).toHaveCSS('border-color', 'rgb(0, 128, 0)')
  })

  test('styled-components applies styles via the next-swc transform', async ({
    page,
  }) => {
    const frame = await openStory(page, 'stories-styledcomponents--default')
    const probe = frame.getByTestId('sc-probe')
    await expect(probe).toBeVisible()
    await expect(probe).toHaveCSS('color', 'rgb(255, 71, 133)')
    // Verify Next.js SWC `styledComponents` displayName transform ran (not only runtime styles).
    await expect(probe).toHaveAttribute('class', /StyledComponents.*__Box/)
  })

  test('@emotion/styled injects styles into the preview', async ({ page }) => {
    const frame = await openStory(page, 'stories-emotion--default')
    const probe = frame.getByTestId('emotion-probe')
    await expect(probe).toBeVisible()
    await expect(probe).toHaveCSS('color', 'rgb(255, 199, 0)')
  })

  test('node: protocol imports load as empty modules instead of crashing the chunk', async ({
    page,
  }) => {
    const moduleErrors: string[] = []
    page.on('pageerror', (err) => moduleErrors.push(err.message))
    const frame = await openStory(page, 'stories-nodeprotocol--default')
    const probe = frame.getByTestId('node-protocol-probe')
    await expect(probe).toBeVisible()
    await expect(probe).toContainText('node:path sep =')
    await expect(probe).toContainText('node:sqlite = undefined')
    expect(moduleErrors.join('\n')).not.toMatch(/Cannot find module 'node:/)
  })

  test('Fast Refresh hot-updates a component and preserves its React state', async ({
    page,
  }) => {
    const probePath = path.resolve(
      sandbox.relativeDir,
      'src/stories/FastRefresh.tsx',
    )
    const original = fs.readFileSync(probePath, 'utf8')
    let didNavigate = false
    page.on('framenavigated', (navigatedFrame) => {
      if (navigatedFrame.url().includes('iframe.html')) didNavigate = true
    })

    try {
      const frame = await openStory(page, 'stories-fastrefresh--default')
      await expect(frame.getByTestId('fr-marker')).toHaveText('FR_MARKER_V1')
      await frame.getByTestId('fr-inc').click()
      await frame.getByTestId('fr-inc').click()
      await frame.getByTestId('fr-inc').click()
      await expect(frame.getByTestId('fr-count')).toHaveText('3')

      didNavigate = false
      fs.writeFileSync(
        probePath,
        original.replace('FR_MARKER_V1', 'FR_MARKER_V2'),
      )

      // The edit must reach the preview...
      await expect(frame.getByTestId('fr-marker')).toHaveText('FR_MARKER_V2', {
        timeout: 30_000,
      })
      // ...with hook state preserved and without a full preview reload.
      await expect(frame.getByTestId('fr-count')).toHaveText('3')
      expect(didNavigate).toBe(false)
    } finally {
      fs.writeFileSync(probePath, original)
    }
  })
})

test.describe(`${sandbox.name} static build`, () => {
  test.setTimeout(300_000)

  test('next/font/local emits the font asset and loads with HTTP 200 in static build-storybook', async ({
    page,
  }) => {
    const sandboxDir = path.resolve(sandbox.relativeDir)
    const storybookStatic = path.join(sandboxDir, 'storybook-static')

    await execFileAsync('pnpm', ['exec', 'storybook', 'build'], {
      cwd: sandboxDir,
      env: { ...process.env, CI: 'true' },
      maxBuffer: 50 * 1024 * 1024,
      shell: process.platform === 'win32',
    })

    const mediaDir = path.join(storybookStatic, 'static', 'media')
    expect(fs.existsSync(mediaDir)).toBe(true)
    const emittedFonts = fs
      .readdirSync(mediaDir)
      .filter((name) => /^test-local-font\.[a-f0-9]+\.woff$/.test(name))
    expect(emittedFonts.length).toBeGreaterThan(0)

    const staticServer = await startStaticServer(storybookStatic)
    try {
      const fontResponses: Array<{ url: string; status: number }> = []
      const failedRequests: Array<{ url: string; status: number }> = []
      page.on('response', (res) => {
        if (/test-local-font\.[a-f0-9]+\.woff(\?|$)/.test(res.url())) {
          fontResponses.push({ url: res.url(), status: res.status() })
        }
        if (res.status() === 404 && !res.url().endsWith('/favicon.ico')) {
          failedRequests.push({ url: res.url(), status: res.status() })
        }
      })

      await page.goto(
        `${staticServer.url}?path=/story/stories-localfont--default`,
        { waitUntil: 'domcontentloaded' },
      )
      await waitForPreviewReady(page)
      const frame = previewFrame(page)
      await expect(frame.getByTestId('local-font-probe')).toBeVisible()

      await expect.poll(() => fontResponses.length).toBeGreaterThan(0)
      for (const entry of fontResponses) {
        expect(entry.status).toBe(200)
      }
      expect(failedRequests).toEqual([])
    } finally {
      await staticServer.close()
    }
  })
})
