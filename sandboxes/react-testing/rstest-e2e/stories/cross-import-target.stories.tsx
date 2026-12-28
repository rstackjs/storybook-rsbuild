import type { Meta, StoryObj } from '@storybook/react'
import { expect } from 'storybook/test'
import { Button } from '../../src/stories/Button'

const meta = {
  title: 'E2E/CrossImportTarget',
  component: Button,
} satisfies Meta<typeof Button>

export default meta
type Story = StoryObj<typeof meta>

export const TargetStory: Story = {
  args: {
    primary: true,
    label: 'Target Button',
  },
  play: async ({ canvasElement }) => {
    expect(canvasElement.textContent).toContain('Target Button')
  },
}
