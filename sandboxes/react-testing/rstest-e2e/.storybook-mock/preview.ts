import type { Preview } from '@storybook/react'
import { sb } from 'storybook/test'

sb.mock('../stories/mocked-dep.ts', { spy: true })

const preview: Preview = {}

export default preview
