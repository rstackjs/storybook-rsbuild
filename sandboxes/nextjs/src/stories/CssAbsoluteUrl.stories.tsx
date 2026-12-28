import type { Meta, StoryObj } from 'storybook-nextjs-rsbuild'
import './css-absolute-url.css'

function AbsUrlProbe() {
  return <div className="sb-abs-url-probe" data-testid="css-abs-url-probe" />
}

const meta = { component: AbsUrlProbe } satisfies Meta<typeof AbsUrlProbe>

export default meta

export const Default: StoryObj<typeof meta> = {}
