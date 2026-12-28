import type { Meta, StoryObj } from '@storybook/react'
import { Button } from '../../src/stories/Button'

const meta = {
  title: 'E2E/AllExcluded',
  component: Button,
  tags: ['!test'],
} satisfies Meta<typeof Button>

export default meta
type Story = StoryObj<typeof meta>

export const OnlyExcluded: Story = {
  args: {
    label: 'All Excluded',
  },
}
