import type { Meta, StoryObj } from '@storybook/react'
import { expect } from 'storybook/test'
import { Button } from '../../src/stories/Button'

const meta = {
  title: 'E2E/TagsAndMeta',
  component: Button,
} satisfies Meta<typeof Button>

export default meta
type Story = StoryObj<typeof meta>

export const IncludedWithReport: Story = {
  args: {
    label: 'Included Story',
    primary: true,
  },
  play: async ({ canvasElement, reporting }) => {
    expect(canvasElement.textContent).toContain('Included Story')
    reporting.addReport({
      type: 'e2e-a11y',
      version: 1,
      result: { violations: 0, passes: 3 },
      status: 'passed',
    })
  },
}

export const ExcludedByTag: Story = {
  tags: ['!test'],
  args: {
    label: 'Should Not Run',
  },
  play: async () => {
    throw new Error('ExcludedByTag should never execute')
  },
}

export const SkippedByTag: Story = {
  tags: ['skip'],
  args: {
    label: 'Should Skip',
  },
  play: async () => {
    throw new Error('SkippedByTag should be skipped before play()')
  },
}
