import type { TaskMetaValue, TestContext } from '@rstest/core'
import {
  getStoryChildren,
  isStory,
  type Meta,
  type Story,
} from 'storybook/internal/csf'
import type {
  ComponentAnnotations,
  ComposedStoryFn,
  Renderer,
} from 'storybook/internal/types'
import { composeStory, getCsfFactoryAnnotations } from 'storybook/preview-api'
import { setViewport } from './viewports'

declare const __STORYBOOK_INITIAL_GLOBALS__: Record<string, unknown> | undefined

export const normalizeTestPath = (filePath?: string): string => {
  if (!filePath) {
    return ''
  }
  return filePath.replaceAll('\\', '/')
}

export const testStory = ({
  exportName,
  story,
  meta,
  skipTags,
  storyId,
  componentPath,
  testName,
  componentName,
}: {
  exportName: string
  story: ComposedStoryFn | Story<Renderer>
  meta: ComponentAnnotations | Meta<Renderer>
  skipTags: string[]
  storyId: string
  componentPath?: string
  testName?: string
  componentName?: string
}) => {
  return async (context: TestContext & { story?: ComposedStoryFn }) => {
    const annotations = getCsfFactoryAnnotations(story, meta)

    const childTest =
      isStory(story) && testName
        ? getStoryChildren(story).find((child) => child.input.name === testName)
        : undefined

    const storyAnnotations = childTest ? childTest.input : annotations.story

    const initialGlobals =
      typeof __STORYBOOK_INITIAL_GLOBALS__ !== 'undefined'
        ? __STORYBOOK_INITIAL_GLOBALS__
        : undefined

    const composedStory = composeStory(
      storyAnnotations,
      annotations.meta!,
      initialGlobals && Object.keys(initialGlobals).length > 0
        ? { initialGlobals }
        : {},
      annotations.preview ??
        (globalThis as { globalProjectAnnotations?: any })
          .globalProjectAnnotations,
      exportName,
    )

    if (
      composedStory === undefined ||
      skipTags.some((tag) => composedStory.tags.includes(tag))
    ) {
      context.skip()
    }

    context.story = composedStory

    context.task.meta.storyId = storyId
    if (componentPath) {
      context.task.meta.componentPath = componentPath
    }
    if (componentName) {
      context.task.meta.componentName = componentName
    }

    try {
      await setViewport(composedStory.parameters, composedStory.globals)

      await composedStory.run(undefined)

      context.task.meta.reports = JSON.parse(
        JSON.stringify(composedStory.reporting.reports ?? []),
      ) as TaskMetaValue
    } finally {
      delete context.story
    }
  }
}
