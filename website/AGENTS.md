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
- Never hand-write the `storybook`, `@rsbuild/core`, `typescript`, `react-native-web`, `@rslib/core`, or `rstack` peer ranges in docs: render them with the `<PeerRange name="storybook" />` theme component (`theme/peer-range.tsx`). Values come from `packages/*/package.json` through `source.define` in `rstack.config.ts`; a new name goes into `peerRanges` there and `theme/env.d.ts`. The `.md` / llms.txt pipeline only renders JSX at the top level or directly inside a top-level paragraph, and prints components nested inside a Markdown table or list as literal text, so use a JSX `<table>` (with `<PeerRange ... cell />`, which escapes `|` for GFM cells in that output) or a plain paragraph, never a Markdown table or list. Lower bounds for other peers (`react`, `vue`, `lit`) stay hand-written.
- When documenting a newly introduced package, option, or feature, add `<ApiMeta addedVersion="x.y.z" />` (imported from `@theme`, defined in `theme/api-meta.tsx`) as a top-level JSX block right below the section heading in both `docs/en` and `docs/zh`. Use the target release version (defaulting to the current version's next patch when no minor/major target is specified). Keep English and Chinese markers aligned.
- Type-checked code blocks: ` ```ts twoslash title=".storybook/main.ts" ` — every `twoslash` block starts with `// @noErrors`: `website` does not depend on `storybook-*-rsbuild` or `@rsbuild/core`, so those imports raise TS2307 and `pnpm --filter website build` fails (`dev` only logs it).

## Chinese prose style

Applies to all Chinese copy in `website/` (`docs/zh/`, `rstack.config.ts` Chinese descriptions, and `theme/`):

1. **No literal jargon translations**: express mechanisms in plain engineering Chinese or keep standard English terms instead of word-for-word literal translations (e.g. avoid 「无头模式」「一等公民」).
2. **No translationese or abstract metaphors**: replace blog-style metaphors and filler modifiers (e.g. 「优雅地」「赋能」「爆炸半径」「开箱即用」滥用) with concrete technical phrasing.
3. **Keep standard English terms & drop redundant glosses**:
   - Keep everyday domain terms in English with consistent casing (`Builder`, `Framework`, `Renderer`, `Preset`, `Addon`, `Story`, `CSF`, `Preview`, `Manager`, `HMR`, `Docgen`, `Sandbox`, `Chunk`, `Bundle`, `ESM`, `CJS`, `CLI`, `CI`, `Hook`, `Agent`, `Skill`).
   - Do not append Chinese or English full-name expansions to baseline acronyms (`JSON`, `YAML`, `API`, `SDK`, `HTTP`, `URL`, `HTML`, `CSS`, `CLI`, `CI`, `CORS`, `ESM`, `HMR`).
   - For niche acronyms (e.g. `MSW`, `MF`, `SWC`, `AST`, `OOM`), add at most a brief Chinese gloss on first mention.
4. **Voice & punctuation**: use full-width punctuation (`：，。；（）`) in prose and half-width only inside code. Use the product, package, or option as the subject instead of 「我们」; break sentences with 「。」 or 「；」 instead of chaining 「——」; prefer natural engineering connectives (此时 / 由于 / 对于 / 无需 / 通过 / 透传 / 即). Treat the source locale as finalized when translating rather than rewriting it.

## Commands

```bash
pnpm --filter website dev      # docs dev server
pnpm --filter website build    # build; runs checkDeadLinks — the validation step for doc edits
pnpm --filter website preview  # preview the build
```
