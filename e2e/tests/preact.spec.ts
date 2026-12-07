import { expect, type Page, test } from '@playwright/test'
import { sandboxes } from '../sandboxes'
import {
  expectDocsStorybookTitle,
  waitForPreviewReady,
} from '../utils/assertions'
import { launchSandbox } from '../utils/sandboxProcess'

const sandbox = sandboxes.find((entry) => entry.name === 'preact')

if (!sandbox) {
  throw new Error('Sandbox definition not found: preact')
}

test.describe(sandbox.name, () => {
  let server: Awaited<ReturnType<typeof launchSandbox>> | null = null

  const getServerUrl = () => {
    if (!server) {
      throw new Error('Storybook server failed to start')
    }
    return server.url
  }

  const openPreview = async (page: Page, query: string) => {
    // Use 'domcontentloaded' instead of 'networkidle' to avoid flakiness
    // with HMR/WebSocket connections that keep the network active
    await page.goto(`${getServerUrl()}${query}`, {
      waitUntil: 'domcontentloaded',
    })
    return waitForPreviewReady(page)
  }

  test.beforeAll(async () => {
    server = await launchSandbox(sandbox)
  })

  test.afterAll(async () => {
    if (server) {
      await server.stop()
      server = null
    }
  })

  test('should load the home page', async ({ page }) => {
    await page.goto(getServerUrl(), { waitUntil: 'domcontentloaded' })
    await expectDocsStorybookTitle(page)
  })

  test('should render a Preact story from args', async ({ page }) => {
    const frame = await openPreview(
      page,
      '?path=/story/example-button--primary&args=label:Preact',
    )

    const button = frame.locator('#storybook-root button')
    await expect(button).toHaveText('Preact')
    await expect(button).toHaveClass(/storybook-button--primary/)
  })

  test('should run hooks in a Preact story', async ({ page }) => {
    const frame = await openPreview(
      page,
      '?path=/story/example-page--logged-out',
    )

    await frame.getByRole('button', { name: 'Log in' }).click()
    await expect(frame.getByText('Jane Doe')).toBeVisible()
  })

  test('should render a Preact story with inline JSX render', async ({
    page,
  }) => {
    const frame = await openPreview(
      page,
      '?path=/story/example-button--custom-render',
    )

    const button = frame.locator('#storybook-root button')
    await expect(button).toHaveText('Custom Render')
    await expect(button).toHaveClass(/storybook-button--primary/)
  })

  test('should render an autodocs page', async ({ page }) => {
    const frame = await openPreview(page, '?path=/docs/example-button--docs')
    const docsRoot = frame.locator('#storybook-docs:not([hidden])')

    await expect(docsRoot).toBeVisible()
    await expect(
      docsRoot.getByRole('heading', { name: 'Button' }),
    ).toBeVisible()
    await expect(
      docsRoot.locator('button.storybook-button--primary').first(),
    ).toBeVisible()
  })

  test('should run a play function in a Preact story', async ({ page }) => {
    const frame = await openPreview(
      page,
      '?path=/story/example-page--logged-in',
    )

    await expect(frame.getByRole('button', { name: 'Log out' })).toBeVisible()
    await expect(frame.getByText('Jane Doe')).toBeVisible()
  })
})
