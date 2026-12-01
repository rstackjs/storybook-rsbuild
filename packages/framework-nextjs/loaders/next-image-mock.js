// Port: @storybook/nextjs/src/images/next-image.tsx
/**
 * Mock `next/image` with a passthrough loader because Storybook has no
 * `/_next/image` optimization endpoint. Ships uncompiled; aliased from
 * `next/image$` in `preset.ts`.
 */
'use client'

import * as _ConfiguredImageLoader from 'next/dist/shared/lib/image-loader.js'
import * as React from 'react'
import * as _NextImage from 'sb-original/next/image'
import { ImageContext } from 'storybook-nextjs-rsbuild/image-context'
import { resolveFallbackLoader } from './next-image-default-loader.js'

// Handle CJS/ESM interop — Rspack may double-wrap the default export
const OriginalImage = _NextImage.default?.default ?? _NextImage.default

const defaultLoader = resolveFallbackLoader(
  _ConfiguredImageLoader,
  'next/image',
)

const MockedNextImage = React.forwardRef(function NextImage(
  { loader, ...props },
  ref,
) {
  const imageParameters = React.useContext(ImageContext)

  return React.createElement(OriginalImage, {
    ref,
    ...imageParameters,
    ...props,
    loader: loader ?? imageParameters?.loader ?? defaultLoader,
  })
})

export default MockedNextImage

export const getImageProps = (props) =>
  _NextImage.getImageProps?.({ loader: defaultLoader, ...props })
