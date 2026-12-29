# website/AGENTS.md

Rspress v2 docs site (content in `docs/`, React 19 theme components in `theme/`, site config registered with `define.doc()` in `rstack.config.ts`).

## Bilingual sync (mandatory)

The site has two locales: English `docs/en` (served at `/`) and Simplified Chinese `docs/zh` (served at `/zh`). The two directories are mirrors — every file in `docs/en` has a counterpart at the same relative path in `docs/zh`, including `_nav.json` and `_meta.json`.

When you add, remove, rename, or edit a doc in one language, make the equivalent change in the other language within the same change. Never leave the trees out of sync. For a removal or rename, ask the user once and name both files in the request (the `docs/en` file and its `docs/zh` counterpart); that single approval covers both — delete/rename them together in the same change.

Translating: keep meaning and structure consistent; leave technical terms, commands, and code blocks unchanged unless localization is required; keep a concise, professional technical-doc style.

- Internal Markdown links and `_nav.json` entries use the **same path in both locales** (no `/zh` prefix) — Rspress resolves the locale automatically (e.g. `/guide/framework/react` in both `en` and `zh`). Exception: frontmatter `hero.actions[].link` in `docs/zh/index.md` is passed verbatim to `<Link>` without locale prefixing, so it must use `/zh/...` (e.g. `/zh/guide/`).
- In `_nav.json` / `_meta.json`, translate the human-readable `text` / `label` values; keep `link`, `name`, and structural keys identical across locales.
- Keep directive keywords (`:::info`, `:::tip`, `:::warning`) in English; translate the title text after them.
- `docs/public/` assets are shared by both locales — no counterpart file needed.

## Authoring

- Pages are Markdown/MDX under `docs/{en,zh}/`. The page title is the first `#` heading — no frontmatter needed. Frontmatter is used only for Rspress page-level keys (e.g. `pageType: home` on `docs/*/index.md`).
- Sidebar order and labels live in each directory's `_meta.json`, nav in `_nav.json`. `_meta.json` is **exhaustive** — anything it does not list is silently hidden from the sidebar, and the build raises no warning. A page in a new subdirectory therefore needs two edits per locale: create `<newdir>/_meta.json` listing its pages, _and_ add `{ "type": "dir", "name": "<newdir>", "label": "<Label>" }` to the parent's `_meta.json` (see the `framework` / `integrations` entries in `docs/{en,zh}/guide/_meta.json`).
- **Signature fidelity**: verify `**Type:**` / `**类型：**` blocks directly against `packages/*/src/types.ts` or built `.d.ts` (never from memory). Keep documented signatures human-readable and structurally identical across `docs/en/` and `docs/zh/` (only comments may differ).
- **Normal user mental model & public surface only**: write current-state docs for normal users — omit `@internal` helpers, internal implementation names, and patch-level bugfix notes. State intentional design constraints directly instead of framing them as "not yet supported".
- **Heading casing & thin package READMEs**: use sentence-style capitalization for English headings on new or rewritten pages (`## Inherited configuration`, not `## Inherited Configuration`), matching surrounding style on small edits to existing pages. Keep every `packages/*/README.md` as a thin pointer to `website/`.
- Never hand-write the `storybook`, `@rsbuild/core`, `typescript`, `react-native-web`, `next`, `@rslib/core`, `rstack`, `@rstest/core`, or `@rstest/browser` peer ranges in docs: render them with the `<PeerRange name="storybook" />` theme component (`theme/peer-range.tsx`). Values come from `packages/*/package.json` through `source.define` in `rstack.config.ts`; a new name goes into `peerRanges` there and `theme/env.d.ts`. The `.md` / llms.txt pipeline only renders JSX at the top level or directly inside a top-level paragraph, and prints components nested inside a Markdown table or list as literal text, so use a JSX `<table>` (with `<PeerRange ... cell />`, which escapes `|` for GFM cells in that output) or a plain paragraph, never a Markdown table or list. Lower bounds for other peers (`react`, `vue`, `lit`) stay hand-written.
- When documenting a newly introduced package, option, or feature, add `<ApiMeta addedVersion="x.y.z" />` (imported from `@theme`, defined in `theme/api-meta.tsx`) as a top-level JSX block right below the section heading in both `docs/en` and `docs/zh`. Use the target release version (defaulting to the current version's next patch when no minor/major target is specified). Keep English and Chinese markers aligned.
- Type-checked code blocks: ` ```ts twoslash title=".storybook/main.ts" ` — every `twoslash` block starts with `// @noErrors`: `website` does not depend on `storybook-*-rsbuild` or `@rsbuild/core`, so those imports raise TS2307 and `pnpm --filter website build` fails (`dev` only logs it).
- **Scope to `storybook-rsbuild` and link upstream**: document setup, Rsbuild/Rspack integration, and builder/framework-specific options; link to official Storybook docs instead of duplicating generic Storybook configuration. Place framework-specific options on their owning framework page.
- **Reader-task and default path first (human + `llms.txt`)**: open each page or section in 1–2 sentences stating what it enables and when to use it, and lead with the default path before caveats or escape hatches. Use realistic config snippets, avoid internal-implementation jargon, and do not overuse `:::` callouts or dense tables.

## Chinese prose style

Applies to all Chinese copy in `website/` (`docs/zh/` guides, API/config docs, release blogs, `i18n.json`, and `theme/` pages):

1. **No literal jargon translations**: never translate English metaphors or terms word-for-word into unnatural Chinese (e.g. avoid 「无头命令行」「活性看门狗」「混淆代理」「棘轮循环」「一等公民」). Express the actual mechanism directly in plain engineering Chinese (e.g. 「非交互式 CLI」「卡死检测」「越权调用」), or keep the English term when standard.
2. **Eliminate translationese & abstract metaphors**: replace Western blog/paper metaphors and padded modifiers (e.g. 「持续策展」「高信号」「甜区」「爆炸半径」「热路径」「胶水」「赋能」「优雅地」) with concrete technical phrasing (e.g. 「持续筛选」「高信息密度」「影响范围」「同步主链路」「适配代码」). Keep established domain terms only in their actual domain (e.g. 「背压」 in flow control; 「快照」「断言」「覆盖率」 in testing).
3. **Keep common English terms & drop redundant expansions**:
   - Keep everyday engineering terms in English with consistent casing (e.g. `CLI`, `API`, `SDK`, `Hook`, `Mock`, `Fixture`, `Runner`, `Pool`, `Worker`, `Watch`, `HMR`, `ESM`, `CJS`, `DOM`, `AST`, `Chunk`, `Bundle`, `Tree-shaking`, `CI`, `Agent`, `Prompt`, `Token`) — never force awkward Chinese equivalents (e.g. 「词元」「键值缓存」).
   - Never append Chinese or English full-name glosses to baseline acronyms (`JSON`, `YAML`, `API`, `SDK`, `HTTP`, `DNS`, `UUID`, `URI`, `TTL`, `CI`, `RPC`, `SSE`, `stdio`, `HTML`, `CSS`, `CLI`, `URL`).
   - For niche/domain acronyms (e.g. `CDP`, `IPC`, `OOM`, `MCP`, `LLM`), add at most a brief Chinese gloss on first mention — never a long English expansion.
4. **Voice & punctuation**: use full-width punctuation (`：，。；（）`) in prose and half-width only inside code. Use the product/feature/option as the subject instead of 「我们」; break sentences with 「。」 instead of chaining 「——」; prefer natural engineering connectives (此时 / 由于 / 对于 / 无需 / 通过 / 透传 / 即). Treat the source locale as finalized during translation rather than rewriting it.

## Commands

```bash
pnpm --filter website dev      # docs dev server
pnpm --filter website build    # build; runs checkDeadLinks — the validation step for doc edits
pnpm --filter website preview  # preview the build
```
