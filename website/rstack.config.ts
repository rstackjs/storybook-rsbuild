import { pluginAlgolia } from '@rspress/plugin-algolia'
import { pluginTwoslash } from '@rspress/plugin-twoslash'
import { readFileSync } from 'node:fs'
import { pluginOpenGraph } from 'rsbuild-plugin-open-graph'
import { pluginFontOpenSans } from 'rspress-plugin-font-open-sans'
import { define } from 'rstack'

const siteOrigin = 'https://storybook.rsbuild.rs'
const siteDescription = 'Storybook builder and frameworks powered by Rsbuild.'
const siteDescriptionZh = '基于 Rsbuild 的 Storybook builder 与框架。'
const siteOgImage =
  'https://assets.rspack.rs/storybook-rsbuild/storybook-rsbuild-og-image.png'

const peerRange = (pkg: string, name: string): string => {
  const manifest = JSON.parse(
    readFileSync(
      new URL(`../packages/${pkg}/package.json`, import.meta.url),
      'utf8',
    ),
  ) as { peerDependencies?: Record<string, string> }
  const range = manifest.peerDependencies?.[name]
  if (!range)
    throw new Error(`"${name}" is not a peerDependency of packages/${pkg}`)
  // Strip prerelease identifiers (e.g. `^11.0.0-rc.1` -> `^11.0.0`) so docs
  // display clean stable ranges while manifests are still on pre-release peers.
  return range.replace(/(\d+\.\d+\.\d+)-[0-9A-Za-z.-]+/g, '$1')
}

// Injected as `__PEER_RANGES__` for the `<PeerRange />` theme component (see
// `theme/peer-range.tsx` and `theme/env.d.ts`), so docs never drift from the
// published manifests. `framework-react` stands in for every framework
// package: `pnpm check-dependency-version` keeps their peer ranges identical.
const peerRanges: typeof __PEER_RANGES__ = {
  storybook: peerRange('framework-react', 'storybook'),
  '@rsbuild/core': peerRange('framework-react', '@rsbuild/core'),
  typescript: peerRange('framework-react', 'typescript'),
  'react-native-web': peerRange(
    'framework-react-native-web',
    'react-native-web',
  ),
  next: peerRange('framework-nextjs', 'next'),
  '@rslib/core': peerRange('addon-rslib', '@rslib/core'),
  rstack: peerRange('addon-rstack', 'rstack'),
  '@rstest/core': peerRange('addon-rstest', '@rstest/core'),
  '@rstest/browser': peerRange('addon-rstest', '@rstest/browser'),
}
define.doc({
  plugins: [
    pluginAlgolia({
      verificationContent: '8D19FD11BAF8DB11',
    }),
    pluginFontOpenSans(),
    pluginTwoslash(),
  ],
  siteOrigin,
  title: 'Storybook Rsbuild',
  description: siteDescription,
  icon: '/storybook-rsbuild.svg',
  logo: {
    light: '/storybook-rsbuild-dark-text.svg',
    dark: '/storybook-rsbuild-light-text.svg',
  },
  themeConfig: {
    socialLinks: [
      {
        icon: 'github',
        mode: 'link',
        content: 'https://github.com/rstackjs/storybook-rsbuild',
      },
    ],
    editLink: {
      docRepoBaseUrl:
        'https://github.com/rstackjs/storybook-rsbuild/tree/main/website/docs',
    },
    locales: [
      {
        lang: 'en',
        label: 'English',
      },
      {
        lang: 'zh',
        label: '简体中文',
        description: siteDescriptionZh,
      },
    ],
  },
  builderConfig: {
    source: {
      define: {
        __PEER_RANGES__: JSON.stringify(peerRanges),
      },
    },
    plugins: [
      pluginOpenGraph({
        url: siteOrigin,
        image: siteOgImage,
        twitter: {
          card: 'summary_large_image',
          image: siteOgImage,
        },
      }),
    ],
  },
})
