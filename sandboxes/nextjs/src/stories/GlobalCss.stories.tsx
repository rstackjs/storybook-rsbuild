import type { Meta, StoryObj } from 'storybook-nextjs-rsbuild'
import './globals.css'

function GlobalCssProbe() {
  return (
    <p className="sb-global-probe" data-testid="global-css-probe">
      Global CSS class applied
    </p>
  )
}

const meta = { component: GlobalCssProbe } satisfies Meta<typeof GlobalCssProbe>

export default meta

export const Default: StoryObj<typeof meta> = {}
