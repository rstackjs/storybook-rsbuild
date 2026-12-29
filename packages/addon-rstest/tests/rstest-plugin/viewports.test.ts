import { describe, expect, it } from 'rstack/test'
import { UnsupportedViewportDimensionError } from 'storybook/internal/preview-errors'
import {
  DEFAULT_VIEWPORT_DIMENSIONS,
  parseViewportDimension,
  resolveViewportDimensions,
} from '../../src/rstest-plugin/viewports'

describe('parseViewportDimension', () => {
  it('parses pixels, unitless numbers, percentages, vw/vh, and em/rem', () => {
    expect(parseViewportDimension('375px', 'width')).toBe(375)
    expect(parseViewportDimension('600', 'height')).toBe(600)
    expect(parseViewportDimension('50%', 'width')).toBe(600)
    expect(parseViewportDimension('50%', 'height')).toBe(450)
    expect(parseViewportDimension('25vw', 'width')).toBe(300)
    expect(parseViewportDimension('50vh', 'height')).toBe(450)
    expect(parseViewportDimension('20rem', 'width')).toBe(320)
    expect(parseViewportDimension('10em', 'height')).toBe(160)
  })

  it('throws UnsupportedViewportDimensionError for unsupported units', () => {
    expect(() => parseViewportDimension('100ch', 'width')).toThrow(
      UnsupportedViewportDimensionError,
    )
  })
})

describe('resolveViewportDimensions', () => {
  it('returns default dimensions when no viewport global is selected', () => {
    expect(resolveViewportDimensions({}, {})).toEqual(
      DEFAULT_VIEWPORT_DIMENSIONS,
    )
  })

  it('resolves built-in MINIMAL_VIEWPORTS and custom viewport options', () => {
    expect(
      resolveViewportDimensions({}, { viewport: { value: 'mobile1' } }),
    ).toEqual({ width: 320, height: 568 })

    expect(
      resolveViewportDimensions(
        {
          viewport: {
            options: {
              compact: {
                name: 'Compact',
                styles: { width: '777px', height: '555px' },
              },
            },
          },
        },
        { viewport: { value: 'compact' } },
      ),
    ).toEqual({ width: 777, height: 555 })
  })

  it('falls back to default dimensions when viewport parameter is disabled', () => {
    expect(
      resolveViewportDimensions(
        { viewport: { disabled: true } },
        { viewport: { value: 'mobile1', isRotated: true } },
      ),
    ).toEqual(DEFAULT_VIEWPORT_DIMENSIONS)
  })

  it('swaps width and height when viewport rotation is enabled', () => {
    expect(
      resolveViewportDimensions(
        {},
        { viewport: { value: 'mobile1', isRotated: true } },
      ),
    ).toEqual({ width: 568, height: 320 })

    expect(
      resolveViewportDimensions(
        {},
        { viewport: { value: 'mobile1', isRotated: false } },
      ),
    ).toEqual({ width: 320, height: 568 })

    expect(
      resolveViewportDimensions({}, { viewport: { isRotated: true } }),
    ).toEqual(DEFAULT_VIEWPORT_DIMENSIONS)
  })
})
