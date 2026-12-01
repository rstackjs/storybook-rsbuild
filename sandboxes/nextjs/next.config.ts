import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // `@sandboxes/nextjs-barrel` is a TS re-export barrel: listing it here makes
  // next-swc emit `__barrel_optimize__` for its named imports, exercising the
  // matchResource -> SWC-chain rule against TS source.
  experimental: {
    optimizePackageImports: ['lucide-react', '@sandboxes/nextjs-barrel'],
  },
  // SWC styled-components transform — must flow through the bridged next-swc
  // loader options (exercised by the StyledComponents story).
  compiler: {
    styledComponents: true,
  },
  transpilePackages: ['@sandboxes/nextjs-transpiled'],
  // Declarative Next.js env — must flow through extracted DefinePlugin data.
  env: {
    NEXT_PUBLIC_FROM_NEXT_CONFIG: 'from-next-config',
  },
}

export default nextConfig
