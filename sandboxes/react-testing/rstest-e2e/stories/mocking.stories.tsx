import { rs } from '@rstest/core'
import type { Meta, StoryObj } from '@storybook/react'
import { expect, mocked } from 'storybook/test'
import { getGreeting, getVersion } from './mocked-dep'
import { getRsLabel } from './rs-mocked-dep'

rs.mock('./rs-mocked-dep', () => ({
  getRsLabel: () => 'RS_MOCKED_LABEL',
}))

function MockDemo() {
  return (
    <div>
      <span data-testid="sb-greeting">{getGreeting('World')}</span>
      <span data-testid="sb-version">{getVersion()}</span>
      <span data-testid="rs-label">{getRsLabel()}</span>
    </div>
  )
}

const meta = {
  title: 'E2E/MockingCoexistence',
  component: MockDemo,
} satisfies Meta<typeof MockDemo>

export default meta
type Story = StoryObj<typeof meta>

export const SbMockSpyAndRsMock: Story = {
  beforeEach: () => {
    mocked(getGreeting).mockReturnValue('SB_MOCKED_GREETING')
  },
  play: async ({ canvas }) => {
    expect(canvas.getByTestId('sb-greeting').textContent).toBe(
      'SB_MOCKED_GREETING',
    )
    expect(canvas.getByTestId('sb-version').textContent).toBe('1.0.0-real')
    expect(mocked(getVersion)).toHaveBeenCalledTimes(1)
    expect(canvas.getByTestId('rs-label').textContent).toBe('RS_MOCKED_LABEL')
  },
}
