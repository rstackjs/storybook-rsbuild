![Storybook Rsbuild](https://github.com/rstackjs/storybook-rsbuild/assets/7237365/00165054-9e3e-4a15-8a99-27985989b9d2)

# Storybook Rsbuild

<p>
  <a href="https://www.npmjs.com/package/storybook-builder-rsbuild"><img src="https://img.shields.io/npm/v/storybook-builder-rsbuild?style=flat-square&color=ff4785" alt="npm version" /></a>
  <a href="https://npmcharts.com/compare/storybook-builder-rsbuild?interval=30"><img src="https://img.shields.io/npm/dm/storybook-builder-rsbuild?style=flat-square&color=%23ff4785" alt="downloads" /></a>
  <a href="https://github.com/rstackjs/storybook-rsbuild/blob/main/LICENSE"><img src="https://img.shields.io/npm/l/storybook-builder-rsbuild?style=flat-square&color=%23ff4785" alt="license" /></a>
</p>

Build your [Storybook](https://storybook.js.org/) with [Rsbuild](https://rsbuild.rs/), unleashing the power of [Rspack](https://rspack.rs/).

## Documentation

Read the v3 (Storybook 10) documentation at **[storybook-v3.rsbuild.rs](https://storybook-v3.rsbuild.rs)**, or see **[storybook.rsbuild.rs](https://storybook.rsbuild.rs)** for the latest v4 (Storybook 11) release.

## Features

- **Fast**: Powered by Rsbuild and Rspack, enjoy lightning-fast build and HMR performance.
- **Framework Support**: Works with React, Vue 3, Vanilla HTML/JS, Web Components, and React Native Web.
- **Storybook Compatible**: Fully compatible with the Storybook ecosystem.

## Packages

| Package                                                                     | Version                                                                                                                                                                | Description                            |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| [storybook-builder-rsbuild](./packages/builder-rsbuild)                     | [![npm](https://img.shields.io/npm/v/storybook-builder-rsbuild?style=flat-square&color=ff4785)](https://npmjs.com/package/storybook-builder-rsbuild)                   | Rsbuild builder for Storybook          |
| [storybook-react-rsbuild](./packages/framework-react)                       | [![npm](https://img.shields.io/npm/v/storybook-react-rsbuild?style=flat-square&color=ff4785)](https://npmjs.com/package/storybook-react-rsbuild)                       | React framework integration            |
| [storybook-vue3-rsbuild](./packages/framework-vue3)                         | [![npm](https://img.shields.io/npm/v/storybook-vue3-rsbuild?style=flat-square&color=ff4785)](https://npmjs.com/package/storybook-vue3-rsbuild)                         | Vue 3 framework integration            |
| [storybook-html-rsbuild](./packages/framework-html)                         | [![npm](https://img.shields.io/npm/v/storybook-html-rsbuild?style=flat-square&color=ff4785)](https://npmjs.com/package/storybook-html-rsbuild)                         | HTML framework integration             |
| [storybook-web-components-rsbuild](./packages/framework-web-components)     | [![npm](https://img.shields.io/npm/v/storybook-web-components-rsbuild?style=flat-square&color=ff4785)](https://npmjs.com/package/storybook-web-components-rsbuild)     | Web Components framework integration   |
| [storybook-react-native-web-rsbuild](./packages/framework-react-native-web) | [![npm](https://img.shields.io/npm/v/storybook-react-native-web-rsbuild?style=flat-square&color=ff4785)](https://npmjs.com/package/storybook-react-native-web-rsbuild) | React Native Web framework integration |
| [storybook-addon-rstack](./packages/addon-rstack)                           | [![npm](https://img.shields.io/npm/v/storybook-addon-rstack?style=flat-square&color=ff4785)](https://npmjs.com/package/storybook-addon-rstack)                         | Rstack configuration addon             |

## Agent Skills

Using an AI coding agent ([Claude Code](https://code.claude.com), [Codex](https://openai.com/index/codex/), [OpenCode](https://opencode.ai), etc.)? Install our agent skills for guided setup and migration:

```bash
npx skills add rstackjs/agent-skills --skill storybook-rsbuild
```

## Credits

Some code is adapted from [storybookjs/storybook](https://github.com/storybookjs/storybook).

## License

[MIT](./LICENSE)
