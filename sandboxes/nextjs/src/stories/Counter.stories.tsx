import type { Meta, StoryObj } from 'storybook-nextjs-rsbuild'
import { Counter } from './Counter'

export default { component: Counter } as Meta<typeof Counter>

export const Default: StoryObj<typeof Counter> = {}
