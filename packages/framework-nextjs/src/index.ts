// Port: @storybook/nextjs-vite/src/index.ts
import type { ReactPreview, ReactTypes } from '@storybook/react'
import { __definePreview } from '@storybook/react'
import type {
  AddonTypes,
  InferTypes,
  PreviewAddon,
  PreviewAddonEntry,
} from 'storybook/internal/csf'
import type { ProjectAnnotations } from 'storybook/internal/types'
import * as nextPreview from './preview'
import type { NextJsTypes } from './types'

export * from '@storybook/react'
export {
  composeStories,
  composeStory,
  setProjectAnnotations,
} from './portable-stories'
export type * from './types'

export function definePreview<Addons extends PreviewAddonEntry[]>(
  preview: { addons?: Addons } & ProjectAnnotations<
    ReactTypes & NextJsTypes & InferTypes<Addons>
  >,
): NextPreview<InferTypes<Addons>> {
  return __definePreview({
    ...preview,
    addons: [nextPreview, ...(preview.addons ?? [])] as PreviewAddon<
      NextJsTypes & InferTypes<Addons>
    >[],
  })
}

export type NextPreview<T extends AddonTypes> = ReactPreview<
  ReactTypes & NextJsTypes & T
>
