import { pluginReact } from '@rsbuild/plugin-react'
import { defineConfig } from '@rstest/core'
import path from 'node:path'
import { storybookTest } from 'storybook-addon-rstest/rstest-plugin'
import { JsonFileReporter } from './json-reporter'

const configDir = process.env.RSTEST_E2E_CONFIG_DIR || '.storybook'
const reportPath = process.env.RSTEST_E2E_REPORT_PATH
const storybookUrl = process.env.RSTEST_E2E_STORYBOOK_URL
const storybookScript = process.env.RSTEST_E2E_STORYBOOK_SCRIPT
const disableAddonDocs =
  process.env.RSTEST_E2E_DISABLE_ADDON_DOCS !== undefined
    ? process.env.RSTEST_E2E_DISABLE_ADDON_DOCS !== '0'
    : undefined
const skipTags = process.env.RSTEST_E2E_SKIP_TAGS
  ? process.env.RSTEST_E2E_SKIP_TAGS.split(',').filter(Boolean)
  : []
const initialGlobals = process.env.RSTEST_E2E_INITIAL_GLOBALS
  ? (JSON.parse(process.env.RSTEST_E2E_INITIAL_GLOBALS) as Record<
      string,
      unknown
    >)
  : undefined
const coverageDir = process.env.RSTEST_E2E_COVERAGE_DIR
const screenshotDir = process.env.RSTEST_E2E_SCREENSHOT_DIR
const explicitReactPlugin = process.env.RSTEST_E2E_EXPLICIT_REACT !== '0'

export default defineConfig({
  projects: [
    {
      name: 'storybook',
      plugins: [
        ...(explicitReactPlugin ? [pluginReact()] : []),
        storybookTest({
          configDir: path.resolve(process.cwd(), configDir),
          ...(storybookUrl ? { storybookUrl } : {}),
          ...(storybookScript ? { storybookScript } : {}),
          ...(disableAddonDocs !== undefined ? { disableAddonDocs } : {}),
          ...(skipTags.length > 0 ? { tags: { skip: skipTags } } : {}),
          ...(initialGlobals ? { initialGlobals } : {}),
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
        ...(screenshotDir
          ? {
              expect: {
                toMatchScreenshot: {
                  screenshotDirectory: screenshotDir,
                },
              },
            }
          : {}),
      },
    },
  ],
  reporters: reportPath
    ? ['default', new JsonFileReporter(reportPath)]
    : ['default'],
  ...(coverageDir
    ? {
        coverage: {
          enabled: true,
          provider: 'v8',
          reporters: ['json'],
          reportsDirectory: coverageDir,
        },
      }
    : {}),
})
