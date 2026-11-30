import { context }                 from 'esbuild'
import { copyFileSync }            from 'node:fs'
import { mkdirSync }               from 'node:fs'
import { readFileSync }            from 'node:fs'
import { writeFileSync }           from 'node:fs'
import { createRequire }           from 'node:module'
import { resolve }                 from 'node:path'
import { sep }                     from 'node:path'
import { compile }                 from 'sass'

const require    = createRequire(import.meta.url)
const sourceRoot = resolve('../src') + sep

const browser = await context({
	bundle: true,
	entryPoints: [
		{ in: 'demo.ts', out: 'demo' },
		...[
			'column-add',
			'column-reorder',
			'column-reorder-freeze',
			'column-resize',
			'edit',
			'edit-freeze/hide',
			'edit-freeze/scroll',
			'edit/lock',
			'edit/move',
			'feed',
			'freeze',
			'freeze/inherit-background',
			'freeze/inherit-border',
			'link',
			'table'
		].map(name => ({ in: `../src/${name}.ts`, out: `table/${name}` }))
	],
	format: 'esm',
	keepNames: true,
	minify: true,
	outdir: 'dist',
	plugins: [{
		name: 'itrocks-sources',
		setup(build) {
			// Package sources normally live alongside these dependencies in an it.rocks project.
			build.onResolve({ filter: /^(\.\.\/)+(contenteditable|plugin)\// }, ({ path }) => ({
				path: require.resolve('@itrocks/' + path.replace(/^(\.\.\/)+/, ''))
			}))
			// Use one class identity even when the package build has emitted JavaScript next to its sources.
			build.onResolve({ filter: /^\.\.?\/.*\.js$/ }, ({ importer, path, resolveDir }) => {
				if (!importer.startsWith(sourceRoot)) return
				return { path: resolve(resolveDir, path.replace(/\.js$/, '.ts')) }
			})
		}
	}],
	splitting: true,
	target: 'es2022'
})

mkdirSync('dist', { recursive: true })
writeFileSync('dist/index.html', readFileSync('index.html', 'utf8').replaceAll('"./dist/', '"./'))
copyFileSync('feed.html', 'dist/feed.html')
for (const [source, target] of [
	['demo.scss', 'demo.css'],
	['../src/column-add.scss', 'column-add.css'],
	['../src/column-resize.scss', 'column-resize.css']
]) {
	writeFileSync(`dist/${target}`, compile(source).css)
}
copyFileSync(resolve('node_modules/prismjs/LICENSE'), 'dist/prism-license.txt')

if (process.argv.includes('--serve')) {
	const { port } = await browser.serve({ host: '127.0.0.1', servedir: '.' })
	console.log(`http://127.0.0.1:${port}/`)
}
else {
	try {
		await browser.rebuild()
	}
	finally {
		await browser.dispose()
	}
}
