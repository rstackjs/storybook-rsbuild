// Port: @storybook/nextjs-vite/src/images/decorator.tsx
import * as React from 'react'
import type { Addon_StoryContext } from 'storybook/internal/types'
// Shared with the next/image mock via the package's own `./image-context`
// export, so provider and consumer resolve to ONE context identity.
// @ts-ignore we must ignore types here as during compilation they are not generated yet
import { ImageContext } from 'storybook-nextjs-rsbuild/image-context'

export const ImageDecorator = (
  Story: React.FC,
  { parameters }: Addon_StoryContext,
): React.ReactNode => {
  if (!parameters.nextjs?.image) {
    return <Story />
  }

  return (
    <ImageContext.Provider value={parameters.nextjs.image}>
      <Story />
    </ImageContext.Provider>
  )
}
