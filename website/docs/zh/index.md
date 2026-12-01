---
pageType: home

hero:
  name: Storybook Rsbuild
  text: 为 Storybook 打造的 Rsbuild 集成
  tagline: 基于 Rsbuild 构建，提供快速、一致的 Storybook 开发体验。
  actions:
    - theme: brand
      text: 快速开始
      link: /zh/guide/
    - theme: alt
      text: GitHub
      link: https://github.com/rstackjs/storybook-rsbuild
  image:
    src: /storybook-rsbuild.svg
    alt: Storybook Rsbuild Logo
features:
  - title: 共享构建配置
    details: 自动继承项目的 rsbuild.config.*，同时保持 Storybook preview 构建环境独立。
    icon: 🧬
  - title: Rspack 极速构建
    details: 基于 Rspack 构建，开发模式默认开启按需编译，并支持持久化文件缓存。
    icon: 🚀
  - title: 多框架支持
    details: 提供 React、Vue 3、Web Components、React Native Web、Next.js 与 HTML 对应的 framework 包。
    icon: 🌈
  - title: Rstack 生态集成
    details: 通过专用 addon，直接复用 Rstack、Rslib 与 Modern.js 项目配置。
    icon: 🦀
  - title: 兼容 Webpack Addon
    details: 通过 webpackAddons 运行基于 webpack 的 Storybook addon 中的 webpackFinal Hook。
    icon: 🧩
  - title: 兼容 Storybook 生态
    details: 默认支持服务端 docgen、sb.mock() 与 Chromatic TurboSnap。
    icon: 💎
---
