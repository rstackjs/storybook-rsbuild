// @ts-expect-error — alias is defined via `rsbuildFinal` `resolve.alias`, not tsconfig.
import { UserAliasMessage } from '@user-alias/probe'
import type { Meta, StoryObj } from 'storybook-nextjs-rsbuild'

// Verifies idiomatic `rsbuildFinal` `resolve.alias` customization.
function UserAliasStory() {
  return <div data-testid="user-alias-probe">{UserAliasMessage}</div>
}

const meta = {
  component: UserAliasStory,
} satisfies Meta<typeof UserAliasStory>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}
