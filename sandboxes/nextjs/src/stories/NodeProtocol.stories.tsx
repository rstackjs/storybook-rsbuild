import * as nodePath from 'node:path'
import * as nodeSqlite from 'node:sqlite'
import type { Meta, StoryObj } from 'storybook-nextjs-rsbuild'

function NodeProtocolProbe() {
  const sep = (nodePath as { sep?: string }).sep ?? '<empty>'
  const sqliteType = typeof (nodeSqlite as { DatabaseSync?: unknown })
    .DatabaseSync
  return (
    <div data-testid="node-protocol-probe">
      node:path sep = {sep} / node:sqlite = {sqliteType}
    </div>
  )
}

const meta = {
  component: NodeProtocolProbe,
} satisfies Meta<typeof NodeProtocolProbe>

export default meta

export const Default: StoryObj<typeof meta> = {}
