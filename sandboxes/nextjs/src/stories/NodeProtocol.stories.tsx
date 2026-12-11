import * as nodePath from 'node:path'
// `node:sqlite` has no bare-name counterpart — exercises the empty-shim branch
// of the `node:` protocol handler (vs `node:path` which falls back to bare).
import * as nodeSqlite from 'node:sqlite'
import type { Meta, StoryObj } from 'storybook-nextjs-rsbuild'

// Regression target for `node:`-prefixed imports in browser bundles: the story
// renders only if `node:` imports are normalized to empty modules / fallbacks.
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
