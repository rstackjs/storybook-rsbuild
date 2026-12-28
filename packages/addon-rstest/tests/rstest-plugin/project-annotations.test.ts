import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'pathe'
import { afterEach, describe, expect, it } from 'rstack/test'
import type { Presets, PreviewAnnotation } from 'storybook/internal/types'
import {
  generateProjectAnnotationsCode,
  isAddonDocsPreviewEntry,
} from '../../src/rstest-plugin/project-annotations'

const tempDirs: string[] = []

async function createTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'addon-rstest-annotations-'))
  tempDirs.push(dir)
  return dir
}

function createPresetsMock(annotations: PreviewAnnotation[]): Presets {
  return {
    apply: async (key: string) => {
      if (key === 'previewAnnotations') {
        return annotations
      }
      return undefined
    },
  } as unknown as Presets
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await rm(dir, { recursive: true, force: true })
  }
})

describe('isAddonDocsPreviewEntry', () => {
  it('matches addon-docs string and object entries', () => {
    expect(
      isAddonDocsPreviewEntry(
        '/node_modules/@storybook/addon-docs/dist/preview.js',
      ),
    ).toBe(true)
    expect(
      isAddonDocsPreviewEntry({
        bare: '@storybook/addon-docs/preview',
        absolute: '/node_modules/@storybook/addon-docs/dist/preview.js',
      }),
    ).toBe(true)
    expect(
      isAddonDocsPreviewEntry('/node_modules/@storybook/react/dist/preview.js'),
    ).toBe(false)
  })
})

describe('generateProjectAnnotationsCode', () => {
  it('generates composeConfigs output for CSF 3 and filters addon-docs when disabled', async () => {
    const dir = await createTempDir()
    const configDir = join(dir, '.storybook')
    await mkdir(configDir, { recursive: true })
    await writeFile(
      join(configDir, 'preview.ts'),
      'export default { parameters: { custom: true } };\n',
    )

    const presets = createPresetsMock([
      '/node_modules/@storybook/react/dist/preview.js',
      {
        bare: '@storybook/addon-docs/preview',
        absolute: '/node_modules/@storybook/addon-docs/dist/preview.js',
      },
    ])

    const disabledDocsCode = await generateProjectAnnotationsCode({
      presets,
      configDir,
      projectRoot: dir,
      disableAddonDocs: true,
    })

    expect(disabledDocsCode).toContain(
      "import { composeConfigs } from 'storybook/preview-api';",
    )
    expect(disabledDocsCode).toContain(
      '/node_modules/@storybook/react/dist/preview.js',
    )
    expect(disabledDocsCode).toContain('.storybook/preview.ts')
    expect(disabledDocsCode).not.toContain('addon-docs')

    const enabledDocsCode = await generateProjectAnnotationsCode({
      presets,
      configDir,
      projectRoot: dir,
      disableAddonDocs: false,
    })
    expect(enabledDocsCode).toContain('addon-docs')
  })

  it('generates CSF 4 composed export when preview uses definePreview', async () => {
    const dir = await createTempDir()
    const configDir = join(dir, '.storybook')
    await mkdir(configDir, { recursive: true })
    await writeFile(
      join(configDir, 'preview.ts'),
      `import { definePreview } from 'storybook-react-rsbuild';\nexport default definePreview({ addons: [] });\n`,
    )

    const presets = createPresetsMock([
      '/node_modules/@storybook/react/dist/preview.js',
    ])

    const code = await generateProjectAnnotationsCode({
      presets,
      configDir,
      projectRoot: dir,
      disableAddonDocs: true,
    })

    expect(code).not.toContain('composeConfigs')
    expect(code).toContain('.default.composed')
    expect(code).toContain('.storybook/preview.ts')
  })

  it('handles re-exported CSF 4 definePreview via runtime Preview tag check', async () => {
    const dir = await createTempDir()
    const configDir = join(dir, '.storybook')
    await mkdir(configDir, { recursive: true })
    await writeFile(
      join(configDir, 'preview.ts'),
      `export { default } from './shared-preview';\n`,
    )

    const presets = createPresetsMock([
      '/node_modules/@storybook/react/dist/preview.js',
    ])

    const code = await generateProjectAnnotationsCode({
      presets,
      configDir,
      projectRoot: dir,
      disableAddonDocs: true,
    })

    expect(code).toContain(
      "import { composeConfigs } from 'storybook/preview-api';",
    )
    expect(code).toContain('const preview = configs[1].default;')
    expect(code).toContain("preview._tag === 'Preview'")
    expect(code).toContain('? preview.composed')
    expect(code).toContain(': composeConfigs(configs);')
  })

  it('handles missing preview file cleanly', async () => {
    const dir = await createTempDir()
    const configDir = join(dir, '.storybook')
    await mkdir(configDir, { recursive: true })

    const presets = createPresetsMock([
      { bare: '@storybook/react/preview', absolute: '' },
    ])

    const code = await generateProjectAnnotationsCode({
      presets,
      configDir,
      projectRoot: dir,
    })

    expect(code).toContain('@storybook/react/preview')
    expect(code).toContain('return composeConfigs(configs);')
    expect(code).not.toContain("_tag === 'Preview'")
  })
})
