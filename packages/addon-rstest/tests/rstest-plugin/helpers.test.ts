import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'pathe'
import { afterEach, describe, expect, it } from 'rstack/test'
import {
  computeIncludeStories,
  createGlobalSetupDataUrl,
  injectPreviewHtml,
} from '../../src/rstest-plugin/helpers'

const tempDirs: string[] = []

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await rm(dir, { recursive: true, force: true })
  }
})

describe('injectPreviewHtml', () => {
  const baseHtml =
    '<!DOCTYPE html><html><head><title>Runner</title><script defer src="mocker-runtime-injected.js"></script></head><body><div id="root"></div></body></html>'

  it('injects FRAMEWORK_OPTIONS, previewHead, previewBody, and upgrades mocker runtime to ESM', () => {
    const result = injectPreviewHtml(baseHtml, {
      frameworkOptions: { strictMode: true, tag: '</script>' },
      previewHead: '<meta name="sb-head" content="ok">',
      previewBody: '<div id="sb-body">hello</div>',
    })

    expect(result).toContain(
      '<script>window.FRAMEWORK_OPTIONS = {"strictMode":true,"tag":"\\u003c/script>"};</script><meta name="sb-head" content="ok"></head>',
    )
    expect(result).toContain(
      '<body><div id="sb-body">hello</div><div id="root">',
    )
    expect(result).toContain(
      '<script type="module" src="/mocker-runtime-injected.js"></script>',
    )
    expect(result).not.toContain('defer src="mocker-runtime-injected.js"')
  })

  it('preserves leading slash on mocker runtime src', () => {
    const html =
      '<html><head><script defer src="/mocker-runtime-injected.js"></script></head><body></body></html>'
    const result = injectPreviewHtml(html, { frameworkOptions: {} })
    expect(result).toContain(
      '<script type="module" src="/mocker-runtime-injected.js"></script>',
    )
  })
})

describe('computeIncludeStories', () => {
  it('resolves directory strings, absolute globs, single files, and object entries', async () => {
    const root = await mkdtemp(join(tmpdir(), 'addon-rstest-stories-'))
    tempDirs.push(root)
    const configDir = join(root, 'apps/web/.storybook')
    await mkdir(configDir, { recursive: true })
    await mkdir(join(root, 'apps/web/src'), { recursive: true })
    await mkdir(join(root, 'packages/shared'), { recursive: true })

    const patterns = computeIncludeStories(
      [
        '../src',
        '../src/**/*.stories.@(ts|tsx)',
        join(root, 'packages/shared/**/*.stories.tsx'),
        '../src/Button.stories.tsx',
        { directory: '../packages/ui', files: '**/*.stories.tsx' },
        { directory: '../packages/core' },
        { directory: '../packages/win', files: '**\\*.stories.tsx' },
      ],
      configDir,
      root,
    )

    expect(patterns).toEqual([
      'apps/web/src/**/*.@(mdx|stories.@(js|jsx|mjs|ts|tsx))',
      'apps/web/src/**/*.stories.@(ts|tsx)',
      'packages/shared/**/*.stories.tsx',
      'apps/web/src/Button.stories.tsx',
      'apps/web/packages/ui/**/*.stories.tsx',
      'apps/web/packages/core/**/*.@(mdx|stories.@(js|jsx|mjs|ts|tsx))',
      'apps/web/packages/win/**/*.stories.tsx',
    ])

    expect(
      computeIncludeStories(
        ['../**/*.stories.tsx'],
        configDir,
        join(root, 'apps/web'),
      ),
    ).toEqual(['**/*.stories.tsx'])

    expect(computeIncludeStories([], configDir, root)).toEqual([])
  })
})

describe('createGlobalSetupDataUrl', () => {
  it('encodes a base64 ESM wrapper passing explicit storybookScript and storybookUrl', () => {
    const dataUrl = createGlobalSetupDataUrl({
      globalSetupPath:
        '/app/node_modules/storybook-addon-rstest/dist/rstest-plugin/global-setup.js',
      storybookScript: 'pnpm storybook --ci',
      storybookUrl: 'http://localhost:6099',
    })

    expect(dataUrl.startsWith('data:text/javascript;base64,')).toBe(true)
    const decoded = Buffer.from(
      dataUrl.slice('data:text/javascript;base64,'.length),
      'base64',
    ).toString('utf8')
    expect(decoded).toContain(
      'import { createStorybookGlobalSetup } from "/app/node_modules/storybook-addon-rstest/dist/rstest-plugin/global-setup.js";',
    )
    expect(decoded).toContain(
      'export const { setup, teardown } = createStorybookGlobalSetup({"storybookScript":"pnpm storybook --ci","storybookUrl":"http://localhost:6099"});',
    )
  })
})
