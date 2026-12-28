// Plain `.js` file with JSX, installed into `sandboxes/nextjs` via
// `file:../../e2e/fixtures/nextjs-transpiled` (outside `pnpm-workspace.yaml`)
// so pnpm materializes it inside `node_modules/.pnpm/.../node_modules/...`.
// Rsbuild's default JS rule skips `.js` under `node_modules`; without
// `transpilePackages: ['@sandboxes/nextjs-transpiled']`, Rspack fails to parse
// the JSX token here.
export const TranspiledBadge = ({ label }) => (
  <span
    data-testid="transpiled-badge"
    style={{ padding: '4px 8px', background: '#0f0', color: '#000' }}
  >
    {label}
  </span>
)
