import type { Meta, StoryObj } from '@storybook/react'
import { expect } from 'storybook/test'
import { Button } from '../../src/stories/Button'
import { TargetStory } from './cross-import-target.stories'

const meta = {
  title: 'E2E/CrossImportConsumer',
  component: Button,
} satisfies Meta<typeof Button>

export default meta
type Story = StoryObj<typeof meta>

export const ConsumerStory: Story = {
  args: {
    ...TargetStory.args,
    label: `Derived from ${TargetStory.args?.label}`,
  },
  play: async ({ canvasElement }) => {
    expect(canvasElement.textContent).toContain('Derived from Target Button')
  },
}
