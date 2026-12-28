import { describe, expect, it } from 'rstack/test'
import {
  isValidTest,
  rstestTransform,
} from '../../src/rstest-plugin/rstest-transform'
import type { ResolvedTagsFilter } from '../../src/rstest-plugin/types'

const defaultTags: ResolvedTagsFilter = {
  include: ['test'],
  exclude: [],
  skip: [],
}

const defaultStories = ['../src/**/*.stories.@(ts|tsx)']

describe('isValidTest', () => {
  it('includes stories matching include tags and excludes matching exclude tags', () => {
    expect(isValidTest(['test', 'dev'], defaultTags)).toBe(true)
    expect(isValidTest(['dev'], defaultTags)).toBe(false)
    expect(
      isValidTest(['test', 'flaky'], {
        include: ['test'],
        exclude: ['flaky'],
        skip: [],
      }),
    ).toBe(false)
  })

  it('retains skipped stories so Rstest reports them as skipped', () => {
    expect(
      isValidTest(['test', 'skip'], {
        include: ['test'],
        exclude: [],
        skip: ['skip'],
      }),
    ).toBe(true)
  })
})

describe('rstestTransform', () => {
  it('transforms CSF 3 stories with autotitle and cross-story import guard', async () => {
    const code = `
      import { Button } from './Button';

      export default {
        component: Button,
      };

      export const Primary = {
        args: { label: 'Primary' },
      };

      export const Secondary = {
        name: 'Custom Secondary',
        args: { label: 'Secondary' },
      };
    `

    const result = await rstestTransform({
      code,
      fileName: '/repo/src/stories/Button.stories.tsx',
      configDir: '/repo/.storybook',
      stories: defaultStories,
      tagsFilter: defaultTags,
    })

    expect(result.code).toContain('from "@rstest/core"')
    expect(result.code).toContain(
      'from "storybook-addon-rstest/internal/test-utils"',
    )
    expect(result.code).toContain(
      '_normalizeTestPath(_expect.getState().testPath) === "/repo/src/stories/Button.stories.tsx"',
    )
    expect(result.code).toContain('title: "stories/Button"')
    expect(result.code).toContain('_test("Primary", _testStory({')
    expect(result.code).toContain('storyId: "stories-button--primary"')
    expect(result.code).toContain('_test("Custom Secondary", _testStory({')
    expect(result.code).toContain('componentPath: "./Button"')
    expect(result.code).toContain('componentName: "Button"')
    expect(result.map.mappings).toBeTruthy()
  })

  it('transforms CSF 4 meta.story() and story.test() into nested describe/test blocks', async () => {
    const code = `
      import preview from '../../.storybook/preview';
      import { Button } from './Button';

      const meta = preview.meta({
        title: 'Example/Csf4Button',
        component: Button,
      });

      export const Primary = meta.story({
        args: { label: 'CSF4' },
      });

      Primary.test('renders label', async () => {});
      Primary.test('handles click', async () => {});
    `

    const result = await rstestTransform({
      code,
      fileName: '/repo/src/stories/Csf4.stories.tsx',
      configDir: '/repo/.storybook',
      stories: defaultStories,
      tagsFilter: defaultTags,
    })

    expect(result.code).toContain('_describe("Primary  ", () => {')
    expect(result.code).toContain('_test("base story", _testStory({')
    expect(result.code).toContain('_test("renders label", _testStory({')
    expect(result.code).toContain('testName: "renders label"')
    expect(result.code).toContain('_test("handles click", _testStory({')
    expect(result.code).toContain('testName: "handles click"')
  })

  it('filters stories by tags including preview-level tags and !test negation', async () => {
    const code = `
      export default {
        title: 'Example/Tagged',
      };

      export const Included = {};
      export const Negated = { tags: ['!test'] };
      export const ExcludedCustom = { tags: ['experimental'] };
      export const Skipped = { tags: ['skip'] };
    `

    const result = await rstestTransform({
      code,
      fileName: '/repo/src/stories/Tagged.stories.tsx',
      configDir: '/repo/.storybook',
      stories: defaultStories,
      tagsFilter: {
        include: ['test'],
        exclude: ['experimental'],
        skip: ['skip'],
      },
      previewLevelTags: ['shared'],
    })

    expect(result.code).toContain('_test("Included"')
    expect(result.code).toContain('_test("Skipped"')
    expect(result.code).toContain('skipTags: ["skip"]')
    expect(result.code).not.toContain('_test("Negated"')
    expect(result.code).not.toContain('_test("ExcludedCustom"')
  })

  it('emits describe.skip when all stories in a file are excluded', async () => {
    const code = `
      export default {
        title: 'Example/Excluded',
        tags: ['!test'],
      };

      export const OnlyStory = {};
    `

    const result = await rstestTransform({
      code,
      fileName: '/repo/src/stories/Excluded.stories.tsx',
      configDir: '/repo/.storybook',
      stories: defaultStories,
      tagsFilter: defaultTags,
    })

    expect(result.code).toContain('_describe.skip("No valid tests found");')
    expect(result.code).not.toContain('_testStory')
  })

  it('throws when meta default export is missing', async () => {
    await expect(
      rstestTransform({
        code: 'export const Orphan = {};',
        fileName: '/repo/src/stories/NoMeta.stories.tsx',
        configDir: '/repo/.storybook',
        stories: defaultStories,
        tagsFilter: defaultTags,
      }),
    ).rejects.toThrow(/missing default export/i)
  })
})
