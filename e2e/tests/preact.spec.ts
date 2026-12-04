import { expect, test } from '@playwright/test'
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
    const currentServer = server
    if (!currentServer) {
      throw new Error('Storybook server failed to start')
    }

    // Use 'domcontentloaded' instead of 'networkidle' to avoid flakiness
    // with HMR/WebSocket connections that keep the network active
    await page.goto(currentServer.url, { waitUntil: 'domcontentloaded' })
    await expectDocsStorybookTitle(page)
  })

  test('should render a Preact story from args', async ({ page }) => {
    const currentServer = server
    if (!currentServer) {
      throw new Error('Storybook server failed to start')
    }

    await page.goto(
      `${currentServer.url}?path=/story/example-button--primary&args=label:Preact`,
      { waitUntil: 'domcontentloaded' },
    )
    const frame = await waitForPreviewReady(page)

    const button = frame.locator('#storybook-root button')
    await expect(button).toHaveText('Preact')
    await expect(button).toHaveClass(/storybook-button--primary/)
  })

  test('should run hooks in a Preact story', async ({ page }) => {
    const currentServer = server
    if (!currentServer) {
      throw new Error('Storybook server failed to start')
    }

    await page.goto(
      `${currentServer.url}?path=/story/example-page--logged-out`,
      {
        waitUntil: 'domcontentloaded',
      },
    )
    const frame = await waitForPreviewReady(page)

    await frame.getByRole('button', { name: 'Log in' }).click()
    await expect(frame.getByText('Jane Doe')).toBeVisible()
  })
})
