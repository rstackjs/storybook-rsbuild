![Storybook Rsbuild](https://github.com/rstackjs/storybook-rsbuild/assets/7237365/00165054-9e3e-4a15-8a99-27985989b9d2)

# Storybook Rsbuild

<p>
  <a href="https://www.npmjs.com/package/storybook-builder-rsbuild"><img src="https://img.shields.io/npm/v/storybook-builder-rsbuild?style=flat-square&color=ff4785" alt="npm version" /></a>
  <a href="https://npmcharts.com/compare/storybook-builder-rsbuild?interval=30"><img src="https://img.shields.io/npm/dm/storybook-builder-rsbuild?style=flat-square&color=%23ff4785" alt="downloads" /></a>
  <a href="https://github.com/rstackjs/storybook-rsbuild/blob/main/LICENSE"><img src="https://img.shields.io/npm/l/storybook-builder-rsbuild?style=flat-square&color=%23ff4785" alt="license" /></a>
</p>

An [Rsbuild](https://rsbuild.rs/)-powered builder, framework packages, and ecosystem addons for [Storybook](https://storybook.js.org/).

## Documentation

- Documentation: **[storybook.rsbuild.rs](https://storybook.rsbuild.rs/guide/)**
- Upgrading from v3: **[Migration Guide](https://storybook.rsbuild.rs/guide/migration)**

## Requirements

`storybook-rsbuild` v4 requires:

- **Storybook** `11` (`^11.0.0`)
- **Rsbuild** `2` (`^2.0.0`)
- **Node.js** `>= 22.12.0`

## Packages

| Package                                                                       | Version                                                                                                                                                                | Description                             | Docs                                                                              |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | --------------------------------------------------------------------------------- |
| [storybook-builder-rsbuild](./packages/builder-rsbuild)                       | [![npm](https://img.shields.io/npm/v/storybook-builder-rsbuild?style=flat-square&color=ff4785)](https://npmjs.com/package/storybook-builder-rsbuild)                   | Rsbuild builder for Storybook           | [Configuration](https://storybook.rsbuild.rs/guide/configuration)                 |
| [storybook-react-rsbuild](./packages/framework-react)                         | [![npm](https://img.shields.io/npm/v/storybook-react-rsbuild?style=flat-square&color=ff4785)](https://npmjs.com/package/storybook-react-rsbuild)                       | React framework integration             | [React](https://storybook.rsbuild.rs/guide/framework/react)                       |
| [storybook-preact-rsbuild](./packages/framework-preact)                       | [![npm](https://img.shields.io/npm/v/storybook-preact-rsbuild?style=flat-square&color=ff4785)](https://npmjs.com/package/storybook-preact-rsbuild)                     | Preact framework integration            | [Preact](https://storybook.rsbuild.rs/guide/framework/preact)                     |
| [storybook-vue3-rsbuild](./packages/framework-vue3)                           | [![npm](https://img.shields.io/npm/v/storybook-vue3-rsbuild?style=flat-square&color=ff4785)](https://npmjs.com/package/storybook-vue3-rsbuild)                         | Vue 3 framework integration             | [Vue 3](https://storybook.rsbuild.rs/guide/framework/vue)                         |
| [storybook-web-components-rsbuild](./packages/framework-web-components)       | [![npm](https://img.shields.io/npm/v/storybook-web-components-rsbuild?style=flat-square&color=ff4785)](https://npmjs.com/package/storybook-web-components-rsbuild)     | Web Components framework integration    | [Web Components](https://storybook.rsbuild.rs/guide/framework/web-components)     |
| [storybook-html-rsbuild](./packages/framework-html)                           | [![npm](https://img.shields.io/npm/v/storybook-html-rsbuild?style=flat-square&color=ff4785)](https://npmjs.com/package/storybook-html-rsbuild)                         | HTML / Vanilla JS framework integration | [HTML](https://storybook.rsbuild.rs/guide/framework/vanilla)                      |
| [storybook-react-native-web-rsbuild](./packages/framework-react-native-web)   | [![npm](https://img.shields.io/npm/v/storybook-react-native-web-rsbuild?style=flat-square&color=ff4785)](https://npmjs.com/package/storybook-react-native-web-rsbuild) | React Native Web framework integration  | [React Native Web](https://storybook.rsbuild.rs/guide/framework/react-native-web) |
| [rsbuild-plugin-react-native-web](./packages/rsbuild-plugin-react-native-web) | [![npm](https://img.shields.io/npm/v/rsbuild-plugin-react-native-web?style=flat-square&color=ff4785)](https://npmjs.com/package/rsbuild-plugin-react-native-web)       | Rsbuild plugin for React Native Web     | [React Native Web](https://storybook.rsbuild.rs/guide/framework/react-native-web) |
| [storybook-nextjs-rsbuild](./packages/framework-nextjs)                       | [![npm](https://img.shields.io/npm/v/storybook-nextjs-rsbuild?style=flat-square&color=ff4785)](https://npmjs.com/package/storybook-nextjs-rsbuild)                     | Next.js framework integration           | [Next.js](https://storybook.rsbuild.rs/guide/framework/nextjs)                    |
| [storybook-addon-rstack](./packages/addon-rstack)                             | [![npm](https://img.shields.io/npm/v/storybook-addon-rstack?style=flat-square&color=ff4785)](https://npmjs.com/package/storybook-addon-rstack)                         | Load `rstack.config.*` in Storybook     | [Rstack](https://storybook.rsbuild.rs/guide/integrations/rstack)                  |
| [storybook-addon-rslib](./packages/addon-rslib)                               | [![npm](https://img.shields.io/npm/v/storybook-addon-rslib?style=flat-square&color=ff4785)](https://npmjs.com/package/storybook-addon-rslib)                           | Load `rslib.config.*` in Storybook      | [Rslib](https://storybook.rsbuild.rs/guide/integrations/rslib)                    |
| [storybook-addon-rstest](./packages/addon-rstest)                             | [![npm](https://img.shields.io/npm/v/storybook-addon-rstest?style=flat-square&color=ff4785)](https://npmjs.com/package/storybook-addon-rstest)                         | Run Storybook stories in Rstest         | [Rstest](https://storybook.rsbuild.rs/guide/integrations/rstest)                  |

## Version Support

| Release       | Storybook | Rsbuild | Node.js      | Documentation                                                                        |
| ------------- | --------- | ------- | ------------ | ------------------------------------------------------------------------------------ |
| v4 (`^4.0.0`) | 11        | 2       | `>= 22.12.0` | [storybook.rsbuild.rs](https://storybook.rsbuild.rs/guide/)                          |
| v3 (`^3.0.0`) | 10        | 1.5 – 2 | `>= 18`      | [storybook-v3.rsbuild.rs](https://storybook-v3.rsbuild.rs/)                          |
| v2 (`^2.0.0`) | 9         | 1       | `>= 18`      | [storybook-v2.rsbuild.rs](https://storybook-v2.rsbuild.rs/)                          |
| v1 (`^1.0.0`) | 8         | 1       | `>= 18`      | [v1 docs](https://github.com/rstackjs/storybook-rsbuild/blob/v1/website/docs/guide/) |

## Agent Skills

Install the Storybook Rsbuild skill for AI coding agents:

```bash
npx skills add rstackjs/agent-skills --skill storybook-rsbuild
```

## Contributing

See [CONTRIBUTING](./CONTRIBUTING) for local development, sandbox builds, and E2E testing.

## Credits

Some code is adapted from [storybookjs/storybook](https://github.com/storybookjs/storybook).

## License

[MIT](./LICENSE)
