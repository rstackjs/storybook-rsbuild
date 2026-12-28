import type { Meta, StoryObj } from 'storybook-nextjs-rsbuild'
import './css-external-url.css'

function ExtUrlProbe() {
  return <div className="sb-ext-url-probe" data-testid="css-ext-url-probe" />
}

const meta = { component: ExtUrlProbe } satisfies Meta<typeof ExtUrlProbe>

export default meta

export const Default: StoryObj<typeof meta> = {}
