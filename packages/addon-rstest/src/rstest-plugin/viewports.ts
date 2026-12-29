import type { Globals, Parameters } from 'storybook/internal/csf'
import { UnsupportedViewportDimensionError } from 'storybook/internal/preview-errors'
import { MINIMAL_VIEWPORTS, type ViewportMap } from 'storybook/viewport'

export interface ViewportsParam {
  viewports?: ViewportMap
  options?: ViewportMap
  disable?: boolean
  disabled?: boolean
}

export interface ViewportsGlobal {
  value?: string
  isRotated?: boolean
  disable?: boolean
}

export const DEFAULT_VIEWPORT_DIMENSIONS = {
  width: 1200,
  height: 900,
}

const validPixelOrNumber = /^\d+(px)?$/
const percentagePattern = /^(\d+(\.\d+)?%)$/
const vwPattern = /^(\d+(\.\d+)?vw)$/
const vhPattern = /^(\d+(\.\d+)?vh)$/
const emRemPattern = /^(\d+)(em|rem)$/

export function parseViewportDimension(
  value: string,
  dimension: 'width' | 'height',
): number {
  if (validPixelOrNumber.test(value)) {
    return Number.parseInt(value, 10)
  }
  if (percentagePattern.test(value)) {
    return Math.round(
      DEFAULT_VIEWPORT_DIMENSIONS[dimension] * (Number.parseFloat(value) / 100),
    )
  }
  if (vwPattern.test(value)) {
    return Math.round(
      DEFAULT_VIEWPORT_DIMENSIONS.width * (Number.parseFloat(value) / 100),
    )
  }
  if (vhPattern.test(value)) {
    return Math.round(
      DEFAULT_VIEWPORT_DIMENSIONS.height * (Number.parseFloat(value) / 100),
    )
  }
  if (emRemPattern.test(value)) {
    return Number.parseInt(value, 10) * 16
  }
  throw new UnsupportedViewportDimensionError({ dimension, value })
}

export function resolveViewportDimensions(
  parameters: Parameters = {},
  globals: Globals = {},
): { width: number; height: number } {
  const viewportsParam: ViewportsParam = parameters.viewport ?? {}
  const viewportsGlobal: ViewportsGlobal =
    typeof globals.viewport === 'string'
      ? { value: globals.viewport }
      : (globals.viewport ?? {})
  const isDisabled = viewportsParam.disable || viewportsParam.disabled
  const selectedViewport = !isDisabled ? viewportsGlobal.value : undefined

  const options: ViewportMap = {
    ...MINIMAL_VIEWPORTS,
    ...viewportsParam.viewports,
    ...viewportsParam.options,
  }

  let width = DEFAULT_VIEWPORT_DIMENSIONS.width
  let height = DEFAULT_VIEWPORT_DIMENSIONS.height

  if (selectedViewport && selectedViewport in options) {
    const { styles } = options[selectedViewport]
    if (styles?.width && styles?.height) {
      width = parseViewportDimension(styles.width, 'width')
      height = parseViewportDimension(styles.height, 'height')
      if (viewportsGlobal.isRotated) {
        ;[width, height] = [height, width]
      }
    }
  }

  return { width, height }
}

export const setViewport = async (
  parameters: Parameters = {},
  globals: Globals = {},
): Promise<void> => {
  const isBrowserMode =
    typeof window !== 'undefined' &&
    Boolean(
      (globalThis as { __RSTEST_BROWSER_OPTIONS__?: unknown })
        .__RSTEST_BROWSER_OPTIONS__,
    )
  if (!isBrowserMode) {
    return
  }

  const { page } = await import('@rstest/browser').catch(() => ({
    page: null,
  }))
  if (!page) {
    return
  }

  const { width, height } = resolveViewportDimensions(parameters, globals)
  await page.viewport(width, height)
}
