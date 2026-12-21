// Single source of truth: package.json "version", injected at build time by
// next.config.mjs. Bump package.json only; every label in the UI follows.
export const APP_VERSION: string = process.env.NEXT_PUBLIC_APP_VERSION ?? '0.0.0'
