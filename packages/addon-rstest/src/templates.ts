import { normalize } from 'pathe'
import { dedent } from 'ts-dedent'
import { DOCUMENTATION_URL, RSTEST_PLUGIN_SOURCE } from './constants'

export function renderRstestConfigTemplate(configDir: string): string {
  const normalizedConfigDir = normalize(configDir)
  return dedent`
    import path from 'node:path';
    import { defineConfig } from '@rstest/core';
    import { storybookTest } from '${RSTEST_PLUGIN_SOURCE}';

    // More info at: ${DOCUMENTATION_URL}
    export default defineConfig({
      projects: [
        {
          name: 'storybook',
          plugins: [
            storybookTest({
              configDir: path.join(import.meta.dirname, ${JSON.stringify(normalizedConfigDir)}),
            }),
          ],
          browser: {
            enabled: true,
            provider: 'playwright',
            headless: true,
            screenshotFailures: false,
            instances: [{ browserName: 'chromium' }],
          },
        },
      ],
    });
  `
}

export const RSTEST_SHIMS_CONTENT =
  '/// <reference types="@rstest/browser" />\n'
