import type { Meta, StoryObj } from '@storybook/react'
import { expect } from 'storybook/test'
import { Button } from '../../src/stories/Button'

const meta = {
  title: 'E2E/FailingStory',
  component: Button,
} satisfies Meta<typeof Button>

export default meta
type Story = StoryObj<typeof meta>

export const IntentionalFailure: Story = {
  args: {
    label: 'Failing Button',
  },
  play: async () => {
    expect('actual-value').toBe('expected-value')
  },
}
