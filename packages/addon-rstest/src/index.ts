import { definePreviewAddon } from 'storybook/internal/csf'

export default () => definePreviewAddon({})

export type {
  StorybookTestOptions,
  TagsFilter,
  UserOptions,
} from './rstest-plugin/types'
