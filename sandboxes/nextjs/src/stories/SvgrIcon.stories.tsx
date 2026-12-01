import type { ComponentType, SVGProps } from 'react'
import type { Meta, StoryObj } from 'storybook-nextjs-rsbuild'
import StarIcon from './star.svg'

// Verifies `@rsbuild/plugin-svgr` configured via `rsbuildFinal` transforms
// `.svg` imports into default-exported React SVG components.
function SvgrIconStory() {
  const Icon = StarIcon as unknown as ComponentType<SVGProps<SVGSVGElement>>
  return (
    <div data-testid="svgr-host">
      <Icon data-testid="svgr-icon" width={48} height={48} />
    </div>
  )
}

const meta = {
  component: SvgrIconStory,
} satisfies Meta<typeof SvgrIconStory>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}
