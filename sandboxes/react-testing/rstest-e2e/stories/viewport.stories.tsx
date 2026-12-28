import type { Meta, StoryObj } from '@storybook/react'
import { expect } from 'storybook/test'
import { Button } from '../../src/stories/Button'

const meta = {
  title: 'E2E/Viewport',
  component: Button,
  parameters: {
    viewport: {
      options: {
        custom777: {
          name: 'Custom 777x555',
          styles: {
            width: '777px',
            height: '555px',
          },
        },
      },
    },
  },
} satisfies Meta<typeof Button>

export default meta
type Story = StoryObj<typeof meta>

export const DefaultViewport: Story = {
  args: { label: 'Default 1200x900' },
  play: async () => {
    expect(window.innerWidth).toBe(1200)
    expect(window.innerHeight).toBe(900)
  },
}

export const MobileViewport: Story = {
  args: { label: 'Mobile 320x568' },
  globals: {
    viewport: { value: 'mobile1' },
  },
  play: async () => {
    expect(window.innerWidth).toBe(320)
    expect(window.innerHeight).toBe(568)
  },
}

export const CustomViewport: Story = {
  args: { label: 'Custom 777x555' },
  globals: {
    viewport: { value: 'custom777' },
  },
  play: async () => {
    expect(window.innerWidth).toBe(777)
    expect(window.innerHeight).toBe(555)
  },
}
