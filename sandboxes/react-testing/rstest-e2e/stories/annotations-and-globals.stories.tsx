import type { Meta, StoryObj } from '@storybook/react'
import { expect } from 'storybook/test'
import { Button } from '../../src/stories/Button'

const meta = {
  title: 'E2E/AnnotationsAndGlobals',
  component: Button,
} satisfies Meta<typeof Button>

export default meta
type Story = StoryObj<typeof meta>

export const PreviewAnnotationsAndInitialGlobals: Story = {
  args: {
    label: 'Annotated Button',
    primary: true,
  },
  play: async ({ canvasElement, parameters, globals }) => {
    expect(canvasElement.textContent).toContain('Annotated Button')
    expect(parameters.previewAnnotationMarker).toBe('loaded-from-preview')
    expect(document.documentElement.dataset.previewDecorator).toBe('applied')
    expect(globals.theme).toBe('dark')
  },
}
