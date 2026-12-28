import { describe, expect, it } from 'rstack/test'
import {
  computeIncludeStories,
  injectPreviewHtml,
} from '../../src/rstest-plugin/helpers'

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
  it('resolves string and object story specifiers relative to Rstest root', () => {
    const patterns = computeIncludeStories(
      [
        '../src/**/*.stories.@(ts|tsx)',
        { directory: '../packages/ui', files: '**/*.stories.tsx' },
        { directory: '../packages/core' },
      ],
      '/workspace/apps/web/.storybook',
      '/workspace',
    )

    expect(patterns).toEqual([
      'apps/web/src/**/*.stories.@(ts|tsx)',
      'apps/web/packages/ui/**/*.stories.tsx',
      'apps/web/packages/core/**/*.@(mdx|stories.@(js|jsx|mjs|ts|tsx))',
    ])
  })
})
