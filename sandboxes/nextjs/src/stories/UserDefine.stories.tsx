import type { Meta, StoryObj } from 'storybook-nextjs-rsbuild'

declare const __USER_DEFINE__: string

// Verifies both `rsbuildFinal` `source.define` and Next.js declarative
// `next.config.ts` `env` values reach the preview runtime.
function UserDefineStory() {
  return (
    <div>
      <div data-testid="user-define-probe">{__USER_DEFINE__}</div>
      <div data-testid="next-config-env-probe">
        {process.env.NEXT_PUBLIC_FROM_NEXT_CONFIG}
      </div>
    </div>
  )
}

const meta = {
  component: UserDefineStory,
} satisfies Meta<typeof UserDefineStory>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}
