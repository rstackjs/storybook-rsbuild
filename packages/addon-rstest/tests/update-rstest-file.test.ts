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

  it('always preserves a unit project for empty and top-level-only flat configs', () => {
    const emptyEditor = new SourceEditor(
      `import { defineConfig } from '@rstest/core';\n\nexport default defineConfig({});\n`,
      'rstest.config.ts',
    )
    expect(updateConfigFile(template, emptyEditor)).toBe(true)
    const emptyOutput = emptyEditor.toString()
    expect(emptyOutput).toContain("name: 'unit'")
    expect(emptyOutput).toContain("name: 'storybook'")

    const topLevelOnlyEditor = new SourceEditor(
      `import { defineConfig } from '@rstest/core';\n\nexport default defineConfig({\n  coverage: { enabled: true },\n});\n`,
      'rstest.config.ts',
    )
    expect(updateConfigFile(template, topLevelOnlyEditor)).toBe(true)
    const topLevelOnlyOutput = topLevelOnlyEditor.toString()
    expect(topLevelOnlyOutput).toContain('coverage: { enabled: true }')
    expect(topLevelOnlyOutput).toContain("name: 'unit'")
    expect(topLevelOnlyOutput).toContain("name: 'storybook'")

    const namedEditor = new SourceEditor(
      `import { defineConfig } from '@rstest/core';\n\nexport default defineConfig({\n  name: 'app',\n  testEnvironment: 'jsdom',\n});\n`,
      'rstest.config.ts',
    )
    expect(updateConfigFile(template, namedEditor)).toBe(true)
    const namedOutput = namedEditor.toString()
    expect(namedOutput).toContain("name: 'app'")
    expect(namedOutput).not.toContain("name: 'unit'")
    expect(namedOutput).toContain("name: 'storybook'")
  })

  it('keeps output.distPath at root while moving other output keys into unit', () => {
    const splitEditor = new SourceEditor(
      `import { defineConfig } from '@rstest/core';

export default defineConfig({
  output: {
    distPath: { root: 'dist-test' },
    cleanDistPath: false,
  },
  testEnvironment: 'jsdom',
});
`,
      'rstest.config.ts',
    )
    expect(updateConfigFile(template, splitEditor)).toBe(true)
    const splitOutput = splitEditor.toString()
    const projectsIdx = splitOutput.indexOf('projects:')
    const distPathIdx = splitOutput.indexOf("distPath: { root: 'dist-test' }")
    const cleanIdx = splitOutput.indexOf('cleanDistPath: false')
    expect(distPathIdx).toBeGreaterThan(-1)
    expect(distPathIdx).toBeLessThan(projectsIdx)
    expect(cleanIdx).toBeGreaterThan(projectsIdx)
    expect(splitOutput).toContain("name: 'unit'")

    const distPathOnlyEditor = new SourceEditor(
      `import { defineConfig } from '@rstest/core';

export default defineConfig({
  output: {
    distPath: { root: 'dist-test' },
  },
});
`,
      'rstest.config.ts',
    )
    expect(updateConfigFile(template, distPathOnlyEditor)).toBe(true)
    const distPathOnlyOutput = distPathOnlyEditor.toString()
    expect(distPathOnlyOutput.match(/output:/g)).toHaveLength(1)
    expect(distPathOnlyOutput).toContain("distPath: { root: 'dist-test' }")
    expect(distPathOnlyOutput).toContain("name: 'unit'")
    expect(distPathOnlyOutput).toContain("name: 'storybook'")
  })

  it('returns false without editing when flat config has top-level spreads or dynamic keys or unsplittable output', () => {
    for (const source of [
      `import { defineConfig } from '@rstest/core';\nconst shared = { coverage: { enabled: true } };\nexport default defineConfig({ ...shared, testEnvironment: 'jsdom' });\n`,
      `import { defineConfig } from '@rstest/core';\nconst key = 'coverage';\nexport default defineConfig({ [key]: { enabled: true }, testEnvironment: 'jsdom' });\n`,
      `import { defineConfig } from '@rstest/core';\nconst sharedOutput = { distPath: { root: 'dist' } };\nexport default defineConfig({ output: sharedOutput });\n`,
      `import { defineConfig } from '@rstest/core';\nconst sharedOutput = {};\nexport default defineConfig({ output: { ...sharedOutput, cleanDistPath: false } });\n`,
      `import { defineConfig } from '@rstest/core';\nconst key = 'distPath';\nexport default defineConfig({ output: { [key]: { root: 'dist' } } });\n`,
    ]) {
      const editor = new SourceEditor(source, 'rstest.config.ts')
      expect(updateConfigFile(template, editor)).toBe(false)
      expect(editor.toString()).toBe(source)
    }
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
