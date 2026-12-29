import { defineConfig } from '@rstest/core'
import path from 'node:path'
import { storybookTest } from 'storybook-addon-rstest/rstest-plugin'

export default defineConfig({
  projects: [
    {
      name: 'storybook',
      plugins: [
        storybookTest({
          configDir: path.join(import.meta.dirname, '.storybook'),
        }),
      ],
      browser: {
        enabled: true,
        provider: 'playwright',
        headless: true,
        screenshotFailures: false,
        instances: [{ browserName: 'chromium' }],
        ...(process.env.CI
          ? { providerOptions: { launch: { channel: 'chrome' } } }
          : {}),
      },
    },
  ],
})
