// Adapted from @storybook/nextjs/src/images/next-legacy-image.tsx
/**
 * Mock `next/legacy/image` with a passthrough loader because Storybook has no
 * `/_next/image` optimization endpoint. Ships uncompiled; aliased from
 * `next/legacy/image$` in `preset.ts` and reaches the real component via
 * `sb-original/next/legacy/image`.
 */
'use client'

import * as _ConfiguredImageLoader from 'next/dist/shared/lib/image-loader.js'
import * as React from 'react'
import * as _NextLegacyImage from 'sb-original/next/legacy/image'
import { ImageContext } from 'storybook-nextjs-rsbuild/image-context'
import { resolveFallbackLoader } from './next-image-default-loader.js'

// Handle CJS/ESM interop — Rspack may double-wrap the default export
const OriginalLegacyImage =
  _NextLegacyImage.default?.default ?? _NextLegacyImage.default

const defaultLoader = resolveFallbackLoader(
  _ConfiguredImageLoader,
  'next/legacy/image',
)

const MockedNextLegacyImage = React.forwardRef(function NextLegacyImage(
  { loader, ...props },
  ref,
) {
  const imageParameters = React.useContext(ImageContext)

  return React.createElement(OriginalLegacyImage, {
    ref,
    ...imageParameters,
    ...props,
    loader: loader ?? imageParameters?.loader ?? defaultLoader,
  })
})

export default MockedNextLegacyImage
