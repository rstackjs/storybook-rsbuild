# storybook-nextjs-rsbuild

Storybook framework for Next.js 16 powered by Rsbuild.

Check out [storybook.rsbuild.rs/guide/framework/nextjs](https://storybook.rsbuild.rs/guide/framework/nextjs) for full documentation.

## Installation

Install `storybook-nextjs-rsbuild` in your Next.js 16 project:

```bash
pnpm add -D storybook-nextjs-rsbuild
```

Configure `.storybook/main.ts`:

```ts
import type { StorybookConfig } from 'storybook-nextjs-rsbuild'

const config: StorybookConfig = {
  stories: ['../src/**/*.stories.@(js|jsx|mjs|ts|tsx)'],
  framework: 'storybook-nextjs-rsbuild',
  staticDirs: ['../public'],
}

export default config
```

## How It Works

- Declarative `next.config.*` settings (`compiler`, `modularizeImports`, `transpilePackages`, `experimental.optimizePackageImports`, `env` / `.env.*`, `images.disableStaticImages`, `images.loaderFile`, `trailingSlash`, `tsconfig.json` / `jsconfig.json` paths) are loaded directly via Next.js's standalone helpers and bridged into Rsbuild alongside Next.js's SWC loader and `@rspack/plugin-react-refresh`.
- Storybook-specific bundler customization (SVGR, Sass/Less, aliases, defines, fallbacks) lives in `rsbuildFinal` in `.storybook/main.ts`. `next.config.webpack()` is not executed.
- Runtime mocks are provided for `next/image`, `next/legacy/image`, `next/link`, `next/navigation`, `next/router`, `next/headers`, `next/cache`, `next/font/google`, `next/font/local`, `next/head`, and `styled-jsx`.

## Agent Skills

Using an AI coding agent? Install the agent skills for guided setup:

```bash
npx skills add rstackjs/agent-skills --skill storybook-rsbuild
```
