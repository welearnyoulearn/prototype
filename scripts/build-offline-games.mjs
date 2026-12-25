#!/usr/bin/env node
// Builds the Student app's offline games (#586): React + GameShell + every live game + their CSS in ONE
// self-contained games.html (inline JS and CSS, icons as data: URIs, system fonts, no network requests).
//
//   pnpm build:offline-games [outDir]      default outDir: ../wlyl-student-mobile/assets/games
//
// Writes <outDir>/games.html, <outDir>/games.json (the bundled catalog: which games the app can play offline)
// and <outDir>/icons/<key>.svg (the list's artwork).
import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = resolve(root, process.argv[2] ?? '../wlyl-student-mobile/assets/games')

// The catalog is dependency-free TypeScript: compile it and import the result.
const catalogJs = await build({ entryPoints: [join(root, 'lib/games/catalog.ts')], bundle: true, format: 'esm', write: false })
const { GAME_CATALOG, GAME_CATEGORIES } = await import(`data:text/javascript;base64,${Buffer.from(catalogJs.outputFiles[0].text).toString('base64')}`)
const games = GAME_CATALOG.filter(g => g.status === 'live')

const icons = {}
await mkdir(join(outDir, 'icons'), { recursive: true })
for (const g of games) {
  const svg = await readFile(join(root, 'public', g.icon))
  icons[g.key] = `data:image/svg+xml;base64,${svg.toString('base64')}`
  await writeFile(join(outDir, 'icons', `${g.key}.svg`), svg)
}

const result = await build({
  entryPoints: [join(root, 'lib/games/offline/entry.tsx')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020', // Android System WebView and iOS 14+ WKWebView
  jsx: 'automatic',
  outdir: 'out', // required with CSS output; nothing is written
  write: false,
  legalComments: 'none',
  logLevel: 'warning',
  define: { 'process.env.NODE_ENV': '"production"', __WLYL_GAME_ICONS__: JSON.stringify(icons) },
})
const text = ext => result.outputFiles.filter(f => f.path.endsWith(ext)).map(f => f.text).join('\n')
// Inline <script>/<style> must not contain their own closing tags.
const js = text('.js').replace(/<\/script/gi, '<\\/script')
const css = text('.css').replace(/<\/style/gi, '<\\/style')

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:">
<title>WLYL games</title>
<style>html,body{margin:0;background:#fbf6ec;overscroll-behavior:none}${css}</style>
</head><body><div id="root"></div><script>${js}</script></body></html>
`
await writeFile(join(outDir, 'games.html'), html)
const catalog = {
  games: games.map(({ key, title, blurb, category, icon, color, modes }) => ({ key, title, blurb, category, icon, color, modes })),
  categories: GAME_CATEGORIES.filter(c => games.some(g => g.category === c.key)),
}
await writeFile(join(outDir, 'games.json'), `${JSON.stringify(catalog, null, 2)}\n`)
console.log(`games.html ${(Buffer.byteLength(html) / 1024).toFixed(0)} KB, ${games.length} games → ${outDir}`)
