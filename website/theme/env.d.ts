// Injected by `source.define` in `rstack.config.ts`; see `peerRanges` there.
declare const __PEER_RANGES__: Record<
  | 'storybook'
  | '@rsbuild/core'
  | 'typescript'
  | 'react-native-web'
  | 'next'
  | '@rslib/core'
  | 'rstack'
  | '@rstest/core'
  | '@rstest/browser',
  string
>

interface ImportMetaEnv {
  readonly SSG_MD: boolean
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
