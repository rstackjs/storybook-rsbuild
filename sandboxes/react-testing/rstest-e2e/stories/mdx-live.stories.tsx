import type { Meta, StoryObj } from '@storybook/react'
import { expect } from 'storybook/test'
// @ts-expect-error MDX module has no ambient declaration in sandbox tsconfig
import LiveDoc, { docMeta } from './live-doc.mdx'

const LiveMdxHost = () => (
  <div data-testid="live-mdx-host">
    <LiveDoc />
  </div>
)

const meta = {
  title: 'E2E/MdxLiveCompile',
  component: LiveMdxHost,
} satisfies Meta<typeof LiveMdxHost>

export default meta
type Story = StoryObj<typeof meta>

export const LiveCompiledMdx: Story = {
  play: async ({ canvasElement }) => {
    expect(typeof LiveDoc).toBe('function')
    expect(docMeta).toBe('compiled-mdx')
    expect(canvasElement.textContent).toContain('Live MDX Heading')
    expect(canvasElement.textContent).toContain(
      'Rendered via addon-docs webpack loader.',
    )
  },
}
