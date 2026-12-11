// Port: @storybook/nextjs/src/image-context.ts
import type { ImageProps, StaticImageData } from 'next/image'
import type { ImageProps as LegacyImageProps } from 'next/legacy/image'
import { createContext } from 'react'

// StaticRequire needs to be in scope for the TypeScript compiler to work.
// See: https://github.com/microsoft/TypeScript/issues/5711
// Since next/image doesn't export StaticRequire we need to re-define it here and set src's type to it.
interface StaticRequire {
  default: StaticImageData
}

type StaticImport = StaticRequire | StaticImageData

export type ImageContextValue = Partial<
  Omit<ImageProps, 'src'> & { src: string | StaticImport }
> &
  Partial<Omit<LegacyImageProps, 'src'>>

export const ImageContext = createContext<ImageContextValue | undefined>(
  undefined,
)
