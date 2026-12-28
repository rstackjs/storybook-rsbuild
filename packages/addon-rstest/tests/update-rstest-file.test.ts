import { describe, expect, it } from 'rstack/test'
import { SourceEditor } from 'storybook/internal/csf-tools'
import { renderRstestConfigTemplate } from '../src/templates'
import {
  isConfigAlreadySetup,
  updateConfigFile,
} from '../src/update-rstest-file'

const template = renderRstestConfigTemplate('.storybook')

describe('isConfigAlreadySetup', () => {
  it('detects direct and aliased storybookTest imports', () => {
    expect(
      isConfigAlreadySetup(
        'rstest.config.ts',
        `
          import { defineConfig } from '@rstest/core';
          import { storybookTest } from 'storybook-addon-rstest/rstest-plugin';
          export default defineConfig({ plugins: [storybookTest()] });
        `,
      ),
    ).toBe(true)

    expect(
      isConfigAlreadySetup(
        'rstest.config.ts',
        `
          import { defineConfig } from '@rstest/core';
          import { storybookTest as sbTest } from 'storybook-addon-rstest/rstest-plugin';
          export default defineConfig({ plugins: [sbTest()] });
        `,
      ),
    ).toBe(true)

    expect(
      isConfigAlreadySetup(
        'rstest.config.ts',
        `
          import { defineConfig } from '@rstest/core';
          export default defineConfig({ testEnvironment: 'jsdom' });
        `,
      ),
    ).toBe(false)
  })
})

describe('updateConfigFile', () => {
  it('appends the storybook project to an existing projects array', () => {
    const existing = `import { defineConfig } from '@rstest/core';

export default defineConfig({
  projects: [
    {
      name: 'unit',
      testEnvironment: 'node',
    },
  ],
});
`
    const editor = new SourceEditor(existing, 'rstest.config.ts')
    expect(updateConfigFile(template, editor)).toBe(true)

    const output = editor.toString()
    expect(output).toContain("import path from 'node:path';")
    expect(output).toContain(
      "import { storybookTest } from 'storybook-addon-rstest/rstest-plugin';",
    )
    expect(output).toContain("name: 'unit'")
    expect(output).toContain("name: 'storybook'")
    expect(output).toContain('path.join(import.meta.dirname, ".storybook")')
  })

  it('wraps a flat config into projects while keeping top-level Rstest keys hoisted', () => {
    const existing = `import { defineConfig } from '@rstest/core';
import { pluginReact } from '@rsbuild/plugin-react';

export default defineConfig({
  coverage: { enabled: true },
  reporters: ['default'],
  plugins: [pluginReact()],
  testEnvironment: 'jsdom',
});
`
    const editor = new SourceEditor(existing, 'rstest.config.ts')
    expect(updateConfigFile(template, editor)).toBe(true)

    const output = editor.toString()
    expect(output).toContain('coverage: { enabled: true }')
    expect(output).toContain("reporters: ['default']")
    expect(output).toContain("name: 'unit'")
    expect(output).toContain('plugins: [pluginReact()]')
    expect(output).toContain("testEnvironment: 'jsdom'")
    expect(output).toContain("name: 'storybook'")
  })

  it('normalizes a non-array projects identifier before appending storybook', () => {
    const existing = `import { defineConfig } from '@rstest/core';

const baseProjects = ['packages/*'];

export default defineConfig({
  projects: baseProjects,
});
`
    const editor = new SourceEditor(existing, 'rstest.config.ts')
    expect(updateConfigFile(template, editor)).toBe(true)

    const output = editor.toString()
    expect(output).toContain('...baseProjects')
    expect(output).toContain("name: 'storybook'")
  })

  it('returns false when config uses an uneditable async function or conflicting binding', () => {
    const asyncFn = `import { defineConfig } from '@rstest/core';
export default defineConfig(async () => {
  const mode = process.env.MODE;
  return { name: mode };
});
`
    const editor1 = new SourceEditor(asyncFn, 'rstest.config.ts')
    expect(updateConfigFile(template, editor1)).toBe(false)

    const conflicting = `import { defineConfig } from '@rstest/core';
const path = { join: () => '' };
export default defineConfig({ testEnvironment: 'node' });
`
    const editor2 = new SourceEditor(conflicting, 'rstest.config.ts')
    expect(updateConfigFile(template, editor2)).toBe(false)
  })
})
