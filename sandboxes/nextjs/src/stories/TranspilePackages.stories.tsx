import { TranspiledBadge } from '@sandboxes/nextjs-transpiled'
import type { Meta, StoryObj } from 'storybook-nextjs-rsbuild'

function TranspilePackagesProbe() {
  return (
    <div data-testid="transpile-packages-probe">
      <TranspiledBadge label="from node_modules dep" />
    </div>
  )
}

const meta = {
  component: TranspilePackagesProbe,
} satisfies Meta<typeof TranspilePackagesProbe>

export default meta

export const Default: StoryObj<typeof meta> = {}
