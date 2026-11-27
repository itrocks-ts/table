import assert           from 'node:assert/strict'
import { readFile }     from 'node:fs/promises'
import { createServer } from 'node:http'

const runtime = process.env.PS_PLAYWRIGHT_MODULE
	|| '/home/baptiste/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs'
const { chromium } = await import(runtime)
const server = createServer(async (request, response) => {
	const url  = new URL(request.url, 'http://localhost')
	const path = url.pathname
	if (path === '/') {
		response.setHeader('Content-Type', 'text/html')
		response.end(`<!doctype html><style>
			table { border-collapse: separate; border-spacing: 0 }
			th, td { min-width: 150px; background: white }
		</style><div><table><thead><tr>
			<th data-freeze>Select</th><th data-freeze>Identity</th>
			<th data-column-id="name">Name</th><th data-column-id="value">Value</th>
		</tr></thead><tbody><tr><td>Select</td><td>Identity</td><td>Name</td><td>Value</td></tr></tbody></table></div>`)
		return
	}
	if (path === '/feed') {
		const row = '<tr><td>Select</td><td>Identity</td><td>Name</td><td>Value</td></tr>'
		response.end(url.searchParams.get('offset') === '20' ? '<table><tbody>' + row.repeat(20) + '</tbody></table>' : '')
		return
	}
	if (!/^\/[a-z-]+\/(?:[a-z-]+\/)*[a-z-]+\.js$/.test(path)) { response.writeHead(404).end(); return }
	try {
		response.setHeader('Content-Type', 'text/javascript')
		response.end(await readFile(new URL(`../..${path}`, import.meta.url)))
	}
	catch { response.writeHead(404).end() }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
let browser
try {
	browser = await chromium.launch({ chromiumSandbox: true, headless: true })
	for (const grouped of [false, true]) for (const selfScrolling of [false, true]) {
		const page = await browser.newPage({ reducedMotion: 'reduce' })
		await page.goto(`http://127.0.0.1:${server.address().port}/`)
		const result = await page.evaluate(async ({ grouped, selfScrolling }) => {
			const { Table } = await import('/table/table.js')
			const { TableColumnAdd } = await import('/table/column-add.js')
			const { TableColumnReorder } = await import('/table/column-reorder.js')
			const { TableFreeze } = await import('/table/freeze.js')
			const element = document.querySelector('table')
			const scroll = selfScrolling ? element : element.parentElement
			scroll.style.cssText = 'width:480px;overflow:auto'
			if (selfScrolling) element.style.display = 'block'
			if (grouped) {
				const group = document.createElement('colgroup')
				for (let index = 0; index < 4; index ++) {
					const col = document.createElement('col')
					if (index < 2) col.dataset.freeze = ''
					group.append(col)
				}
				element.prepend(group)
			}
			const table = new Table(element, { plugins: [TableColumnReorder, TableFreeze, TableColumnAdd] })
			const addition = table.plugins.TableColumnAdd
			const positions = () => [...element.rows].map(row => [...row.cells].slice(0, 2)
				.map(cell => cell.getBoundingClientRect().left))
			const before = positions()
			scroll.scrollLeft = 120
			const scrolled = positions()
			let loaded
			const content = text => ({
				header: Object.assign(document.createElement('th'), { textContent: 'Metric' }),
				cells: [Object.assign(document.createElement('td'), { textContent: text })]
			})
			await addition.add({ id: 'metric', create: () => content(''),
				load: () => new Promise(resolve => { loaded = resolve }) })
			const added = positions()
			loaded(content('Loaded value'))
			await new Promise(resolve => setTimeout(resolve, 400))
			const afterLoad = positions()
			scroll.scrollLeft = 0
			const returned = positions()
			await addition.remove('metric')
			return { before, scrolled, added, afterLoad, returned, removed: positions() }
		}, { grouped, selfScrolling })
		for (const phase of ['scrolled', 'added', 'afterLoad', 'returned', 'removed']) {
			assert.deepEqual(result[phase], result.before, JSON.stringify({ grouped, selfScrolling, phase, result }))
		}
		console.log('PASS frozen columns survive addition and values after horizontal scrolling', { grouped, selfScrolling })
		await page.close()
	}

	for (const zoom of [.999, 1.1]) {
		const page = await browser.newPage()
		await page.goto(`http://127.0.0.1:${server.address().port}/`)
		// Fractional zoom reproduces the one-pixel jump with a fractional scroll offset.
		await page.addStyleTag({ content: `
			table {
				border-collapse: collapse;
				display: block;
				height: 250px;
				overflow: auto;
				zoom: ${zoom};
			}
			th, td { border-bottom: 1px solid #ddd; height: 35px }
		` })
		await page.evaluate(async multipleRows => {
			const { Table } = await import('/table/table.js')
			const { TableColumnResize } = await import('/table/column-resize.js')
			const { TableFeed } = await import('/table/feed.js')
			const { TableFreeze } = await import('/table/freeze.js')
			const { TableFreezeInheritBorder } = await import('/table/freeze/inherit-border.js')
			const element = document.querySelector('table')
			if (multipleRows) element.tHead.append(element.tHead.rows[0].cloneNode(true))
			const tbody   = element.tBodies[0]
			const row     = tbody.rows[0]
			for (let index = 1; index < 20; index ++) tbody.append(row.cloneNode(true))
			element.dataset.feed = '/feed'
			new Table(element, { plugins: [TableColumnResize, TableFeed, TableFreeze, TableFreezeInheritBorder] })
			element.scrollTop = element.scrollHeight
		}, zoom > 1)
		await page.waitForFunction(() => document.querySelector('tbody').rows.length === 40)
		const headers   = page.locator('th[data-column-id="name"]')
		const header    = headers.first()
		const positions = () => headers.evaluateAll(cells => cells.map(cell => cell.getBoundingClientRect().top))
		const beforeY   = await positions()
		const before    = await header.boundingBox()
		const edge      = { x: before.x + before.width - 3, y: before.y + before.height / 2 }
		await page.mouse.move(edge.x, edge.y)
		await page.mouse.down()
		await page.mouse.move(edge.x + 20, edge.y)
		const during  = await header.boundingBox()
		const duringY = await positions()
		await page.mouse.up()
		assert.ok(during.width > before.width)
		assert.deepEqual(duringY, beforeY, 'Resizing after a feed must keep the frozen header at the same height')
		assert.deepEqual(await positions(), beforeY)
		console.log('PASS frozen header stays in place during resizing after a feed', { zoom })
		await page.close()
	}
}
finally {
	await browser?.close()
	await new Promise(resolve => server.close(resolve))
}
