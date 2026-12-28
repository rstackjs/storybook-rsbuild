import type { Meta, StoryObj } from '@storybook/react'
import { expect } from 'storybook/test'
import { Button } from '../../src/stories/Button'

const meta = {
  title: 'E2E/GlobalSetupEnv',
  component: Button,
} satisfies Meta<typeof Button>

export default meta
type Story = StoryObj<typeof meta>

export const DoesNotLeakStorybookScriptToBrowser: Story = {
  args: {
    label: 'Global Setup Verified',
    primary: true,
  },
  play: async ({ canvasElement }) => {
    const runtimeProcess = (
      globalThis as { process?: { env?: Record<string, unknown> } }
    ).process
    expect(runtimeProcess?.env?.__STORYBOOK_SCRIPT__).toBeUndefined()
    expect(
      (globalThis as Record<string, unknown>).__STORYBOOK_SCRIPT__,
    ).toBeUndefined()
    expect(canvasElement.textContent).toContain('Global Setup Verified')
  },
}
