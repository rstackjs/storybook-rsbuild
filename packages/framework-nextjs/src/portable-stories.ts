// Port: @storybook/nextjs-vite/src/portable-stories.ts
import {
  INTERNAL_DEFAULT_PROJECT_ANNOTATIONS as reactAnnotations,
  type Meta,
  type ReactRenderer,
} from '@storybook/react'
import type {
  Args,
  ComposedStoryFn,
  NamedOrDefaultProjectAnnotations,
  NormalizedProjectAnnotations,
  ProjectAnnotations,
  Store_CSFExports,
  StoriesWithPartialProps,
  StoryAnnotationsOrFn,
} from 'storybook/internal/types'
import {
  composeConfigs,
  composeStories as originalComposeStories,
  composeStory as originalComposeStory,
  setProjectAnnotations as originalSetProjectAnnotations,
  setDefaultProjectAnnotations,
} from 'storybook/preview-api'
import * as nextJsAnnotations from './preview'

const INTERNAL_DEFAULT_PROJECT_ANNOTATIONS: ProjectAnnotations<ReactRenderer> =
  composeConfigs([reactAnnotations, nextJsAnnotations])

/**
 * Sets the global Storybook project annotations (from `.storybook/preview`)
 * layered on top of the default React + Next.js preview annotations for use
 * with `composeStory` / `composeStories` in tests.
 */
export function setProjectAnnotations(
  projectAnnotations:
    | NamedOrDefaultProjectAnnotations<any>
    | NamedOrDefaultProjectAnnotations<any>[],
): NormalizedProjectAnnotations<ReactRenderer> {
  setDefaultProjectAnnotations(INTERNAL_DEFAULT_PROJECT_ANNOTATIONS)
  return originalSetProjectAnnotations(
    projectAnnotations,
  ) as NormalizedProjectAnnotations<ReactRenderer>
}

/**
 * Composes a single story with meta, optional project annotations, and the
 * default React + Next.js preview annotations.
 */
export function composeStory<TArgs extends Args = Args>(
  story: StoryAnnotationsOrFn<ReactRenderer, TArgs>,
  componentAnnotations: Meta<any>,
  projectAnnotations?: ProjectAnnotations<ReactRenderer>,
  exportsName?: string,
): ComposedStoryFn<ReactRenderer, Partial<TArgs>> {
  const globalAnnotations = (
    globalThis as typeof globalThis & {
      globalProjectAnnotations?: ProjectAnnotations<ReactRenderer>
    }
  ).globalProjectAnnotations

  return originalComposeStory<ReactRenderer, TArgs>(
    story as StoryAnnotationsOrFn<ReactRenderer, Args>,
    componentAnnotations,
    projectAnnotations,
    globalAnnotations ?? INTERNAL_DEFAULT_PROJECT_ANNOTATIONS,
    exportsName,
  )
}

/**
 * Composes all stories exported from a CSF module with the default React +
 * Next.js preview annotations.
 */
export function composeStories<
  TModule extends Store_CSFExports<ReactRenderer, any>,
>(csfExports: TModule, projectAnnotations?: ProjectAnnotations<ReactRenderer>) {
  const composedStories = originalComposeStories(
    csfExports,
    projectAnnotations as ProjectAnnotations<ReactRenderer>,
    composeStory as any,
  )

  return composedStories as unknown as Omit<
    StoriesWithPartialProps<ReactRenderer, TModule>,
    keyof Store_CSFExports
  >
}
