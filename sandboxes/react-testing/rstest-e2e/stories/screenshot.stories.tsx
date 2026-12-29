import { page } from '@rstest/browser'
import { expect as rstestExpect } from '@rstest/core'
import type { Meta, StoryObj } from '@storybook/react'
import { Button } from '../../src/stories/Button'

const meta = {
  title: 'E2E/Screenshot',
  component: Button,
} satisfies Meta<typeof Button>

export default meta
type Story = StoryObj<typeof meta>

export const VisualButton: Story = {
  args: {
    primary: true,
    size: 'large',
    label: 'Visual Screenshot Test',
  },
  play: async () => {
    const button = page.getByRole('button', { name: 'Visual Screenshot Test' })
    await rstestExpect.element(button).toBeVisible()
    await rstestExpect(button).toMatchScreenshot('visual-button.png')
  },
}
