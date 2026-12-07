import { useLang } from '@rspress/core/runtime'
import { Layout as BaseLayout } from '@rspress/core/theme-original'
import {
  Search as PluginAlgoliaSearch,
  ZH_LOCALES,
} from '@rspress/plugin-algolia/runtime'
import { NavIcon } from '@rstackjs/doc-ui/nav-icon'
import './index.css'

export * from '@rspress/core/theme-original'
export { ApiMeta, type ApiMetaProps } from './api-meta'
export { PeerRange } from './peer-range'

export const Layout = () => {
  return <BaseLayout beforeNavTitle={<NavIcon />} />
}

export const Search = () => {
  const lang = useLang()
  return (
    <PluginAlgoliaSearch
      docSearchProps={{
        appId: '9P1TZPCO0M', // cspell:disable-line
        apiKey: '0c634b2461f6d52185f373adf28888b5', // cspell:disable-line
        indexName: 'storybook-rsbuild',
        searchParameters: {
          facetFilters: [`lang:${lang}`],
        },
      }}
      locales={ZH_LOCALES}
    />
  )
}
