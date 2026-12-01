// Under strict pnpm isolation, Next.js's bundled `dist/styled-jsx/types/global.d.ts`
// resolves `declare module 'react'` inside `next`'s virtual-store directory where
// `@types/react` is not installed. Re-declare the `styled-jsx` `<style jsx>`
// attribute augmentation here so `sandboxes/nextjs` type-checks cleanly.
import 'react'

declare module 'react' {
  interface StyleHTMLAttributes<T> extends HTMLAttributes<T> {
    jsx?: boolean
    global?: boolean
  }
}
