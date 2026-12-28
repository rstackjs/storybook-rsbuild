import type { Meta, StoryObj } from '@storybook/react'
import { expect } from 'storybook/test'
import { Button } from '../../src/stories/Button'
// @ts-expect-error MDX imports are stubbed when disableAddonDocs is enabled
import ConfigureDocs from '../../src/stories/Configure.mdx'

const meta = {
  title: 'E2E/MdxImportStub',
  component: Button,
} satisfies Meta<typeof Button>

export default meta
type Story = StoryObj<typeof meta>

export const StubbedMdxImport: Story = {
  args: {
    label: 'MDX Stubbed',
    primary: true,
  },
  play: async ({ canvasElement }) => {
    expect(ConfigureDocs).toEqual({})
    expect(canvasElement.textContent).toContain('MDX Stubbed')
  },
}
