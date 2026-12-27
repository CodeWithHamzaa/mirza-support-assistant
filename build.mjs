// Builds dist/server.js, dist/web (served by the server) and dist/demo (a static copy for GitHub Pages).
import { build } from 'esbuild'
import { cp, mkdir, rm, writeFile } from 'node:fs/promises'

await rm('dist', { recursive: true, force: true })
await build({ entryPoints: ['src/server/main.ts'], outfile: 'dist/server.js', bundle: true, platform: 'node', target: 'node22', format: 'esm' })
await build({ entryPoints: { knowledge: 'src/server/load-knowledge.ts' }, outdir: 'dist/tmp', bundle: true, platform: 'node', format: 'esm' })

await mkdir('dist/web', { recursive: true })
await build({ entryPoints: ['web/main.ts'], outfile: 'dist/web/main.js', bundle: true, minify: true, target: 'es2022', format: 'esm' })
for (const file of ['index.html', 'widget.html', 'style.css', 'icon.svg']) await cp(`web/${file}`, `dist/web/${file}`)
const font = (name) => cp(`node_modules/@fontsource-variable/${name}/files/${name}-latin-wght-normal.woff2`, `dist/web/${name}.woff2`)
await font('manrope')
await font('jetbrains-mono')

await cp('dist/web', 'dist/demo', { recursive: true })
const { loadKnowledge } = await import('./dist/tmp/knowledge.js')
await writeFile('dist/demo/knowledge.json', JSON.stringify(loadKnowledge('knowledge')))
await writeFile('dist/demo/config.json', JSON.stringify({ mode: 'demo', simulated: true }))
await writeFile('dist/demo/.nojekyll', '')
await rm('dist/tmp', { recursive: true })
