import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // Listed here to confirm `optimizePackageImports` in next.config.ts is
  // accepted without error; barrel files use standard Rspack tree-shaking.
  experimental: {
    optimizePackageImports: ['lucide-react', '@sandboxes/nextjs-barrel'],
  },
  compiler: {
    styledComponents: true,
  },
  transpilePackages: ['@sandboxes/nextjs-transpiled'],
  env: {
    NEXT_PUBLIC_FROM_NEXT_CONFIG: 'from-next-config',
  },
}

export default nextConfig
