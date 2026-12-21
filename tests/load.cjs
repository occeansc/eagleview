// Offline TypeScript loader for the unit tests: transpiles lib/*.ts on the fly and resolves
// relative and "@/" imports from the repository, so no build step or network is needed.
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const root = path.resolve(__dirname, '..')
const cache = new Map()

function resolveFile(from, spec) {
  const base = spec.startsWith('@/') ? path.join(root, spec.slice(2)) : path.resolve(path.dirname(from), spec)
  for (const ext of ['.ts', '.tsx', '/index.ts']) if (fs.existsSync(base + ext)) return base + ext
  return null
}

function load(relative, deps = {}) {
  const filename = path.isAbsolute(relative) ? relative : path.join(root, relative)
  const useCache = Object.keys(deps).length === 0
  if (useCache && cache.has(filename)) return cache.get(filename)
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
  })
  const module = { exports: {} }
  if (useCache) cache.set(filename, module.exports)
  const req = name => {
    if (deps[name]) return deps[name]
    if (name === 'next/dynamic') return () => () => null
    if (name.startsWith('.') || name.startsWith('@/')) {
      const file = resolveFile(filename, name)
      if (file) return load(file)
    }
    return require(name)
  }
  new Function('require', 'module', 'exports', outputText)(req, module, module.exports)
  if (useCache) cache.set(filename, module.exports)
  return module.exports
}

module.exports = { load, root }
