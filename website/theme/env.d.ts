// Injected by `source.define` in `rstack.config.ts`; see `peerRanges` there.
declare const __PEER_RANGES__: Record<
  | 'storybook'
  | '@rsbuild/core'
  | 'typescript'
  | 'react-native-web'
  | '@rslib/core'
  | 'rstack',
  string
>

interface ImportMetaEnv {
  readonly SSG_MD: boolean
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
