// Port: @storybook/nextjs/src/images/next-image-default-loader.tsx
/**
 * Passthrough image loader shared by the `next/image` and `next/legacy/image`
 * mocks. Serves source URLs directly (appending `w`/`q` params) instead of
 * routing through Next.js's `/_next/image` optimizer.
 */
export function makeDefaultLoader(componentName) {
  return function defaultLoader({ src, width, quality = 75 }) {
    const missingValues = []
    if (!src) missingValues.push('src')
    if (!width) missingValues.push('width')
    if (missingValues.length > 0) {
      throw new Error(
        `Next Image Optimization requires ${missingValues.join(', ')} to be provided. ` +
          `Make sure you pass them as props to the \`${componentName}\` component. ` +
          `Received: ${JSON.stringify({ src, width, quality })}`,
      )
    }

    const base =
      globalThis.location?.href &&
      /^https?:\/\//i.test(globalThis.location.href)
        ? globalThis.location.href
        : 'http://localhost'
    const url = new URL(src, base)
    if (!url.searchParams.has('w') && !url.searchParams.has('q')) {
      url.searchParams.set('w', width.toString())
      url.searchParams.set('q', quality.toString())
    }
    if (!src.startsWith('http://') && !src.startsWith('https://')) {
      return url.toString().slice(url.origin.length)
    }
    return url.toString()
  }
}

/**
 * Use the project's configured `images.loaderFile` when aliased onto
 * `sb-original/next-image-loader`, falling back to Storybook's passthrough
 * loader when no custom loader file is configured.
 */
export function resolveFallbackLoader(
  configuredImageLoaderModule,
  componentName,
) {
  const configuredLoader =
    configuredImageLoaderModule?.default?.default ??
    configuredImageLoaderModule?.default ??
    configuredImageLoaderModule
  if (typeof configuredLoader === 'function') {
    return configuredLoader
  }
  return makeDefaultLoader(componentName)
}
