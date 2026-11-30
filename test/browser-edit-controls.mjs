import assert           from 'node:assert/strict'
import { readFile }     from 'node:fs/promises'
import { createServer } from 'node:http'

const { chromium } = await import(process.env.PS_PLAYWRIGHT_MODULE ?? 'playwright')

const server = createServer(async (request, response) => {
	const path = new URL(request.url, 'http://localhost').pathname
	if (path === '/') {
		response.setHeader('Content-Type', 'text/html')
		response.end(`<!doctype html>
			<style>td { padding: 12px }</style>
			<form><table><tbody><tr>
				<td><input name="name" value="first"><input type="hidden" name="id" value="4"></td>
				<td><textarea name="note"></textarea></td>
				<td><select name="status"><option>Draft</option><option>Ready</option></select></td>
				<td><button type="button">Remove</button></td>
				<td>Plain text</td>
			</tr></tbody></table></form>
			<script type="module">
				import { Table } from '/table/table.js'
				import { TableEdit } from '/table/edit.js'
				import { TableEditMove } from '/table/edit/move.js'
				const selectors = ['input:not([type=hidden])', 'textarea', 'select']
				window.edit = new TableEdit({
					control: (cell, column) => {
						if (column === 4) return undefined
						return selectors[column] ? cell.querySelector(selectors[column]) : null
					}
				})
				new Table(document.querySelector('table'), { plugins: [edit, TableEditMove] })
				window.input = document.querySelector('[name=name]')
				document.querySelector('button').onclick = event => event.target.dataset.clicked = 'yes'
			</script>`)
		return
	}
	if (!/^\/(?:(contenteditable|plugin)\/|table\/(?:edit(?:-freeze)?\/)?)[a-z-]+\.js$/.test(path)) {
		response.writeHead(404).end()
		return
	}
	try {
		response.setHeader('Content-Type', 'text/javascript')
		response.end(await readFile(new URL(`../..${path}`, import.meta.url)))
	}
	catch {
		response.writeHead(404).end()
	}
})

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
let browser
try {
	browser = await chromium.launch({
		chromiumSandbox: true,
		executablePath: process.env.PS_CHROMIUM,
		headless: true
	})
	const page   = await browser.newPage()
	const errors = []
	page.on('pageerror', error => errors.push(error))
	await page.goto(`http://127.0.0.1:${server.address().port}/`)

	await page.locator('td').first().click({ position: { x: 3, y: 3 } })
	assert.equal(await page.evaluate(() => document.activeElement === input), true)
	assert.equal(await page.evaluate(() => input.selectionStart), 'first'.length)
	await page.keyboard.type(' row')
	await page.keyboard.press('Tab')
	assert.equal(await page.evaluate(() => edit.selected().cellIndex), 1)
	await page.keyboard.type('first line')
	await page.keyboard.press('Enter')
	await page.keyboard.type('second line')
	await page.locator('select').selectOption('Ready')
	await page.locator('button').click()
	assert.equal(await page.locator('button').getAttribute('data-clicked'), 'yes')

	const editableCell = page.locator('td').last()
	const height       = () => editableCell.evaluate(cell => cell.getBoundingClientRect().height)
	const closedHeight = await height()
	await editableCell.click()
	await page.locator('div[contenteditable]').fill('Edited text')
	assert.ok(Math.abs(await height() - closedHeight) < 1)
	await page.keyboard.press('ArrowDown')
	await page.keyboard.press('Enter')
	assert.equal(await page.evaluate(() => edit.selected() === document.querySelector('td:last-child')), true)
	await page.locator('td').first().click({ position: { x: 3, y: 3 } })
	assert.equal(await page.locator('td').last().textContent(), 'Edited text')
	assert.deepEqual(await page.evaluate(() => Array.from(new FormData(document.querySelector('form')))), [
		['name', 'first row'],
		['id', '4'],
		['note', 'first line\nsecond line'],
		['status', 'Ready']
	])
	assert.equal(await page.evaluate(() => document.querySelector('[name=name]') === input), true)

	await page.setContent(`<!doctype html><style>
		.scroller { height: 58px; overflow: auto; width: 220px }
		table { border-spacing: 0 }
		th, td { background: white; box-sizing: border-box; height: 32px; min-width: 120px; padding: 4px }
		</style><div class="scroller"><table><thead><tr><th data-freeze>Code</th><th>Label</th><th>Stock</th></tr>
		</thead><tbody><tr><td>R-1</td><td>Seal</td><td>3</td></tr></tbody></table></div>`)
	const position = await page.evaluate(async () => {
		const { Table } = await import('/table/table.js')
		const { TableEdit } = await import('/table/edit.js')
		const { TableEditFreezeHide } = await import('/table/edit-freeze/hide.js')
		const { TableFreeze } = await import('/table/freeze.js')
		const element = document.querySelector('table')
		new Table(element, { plugins: [TableEditFreezeHide, TableEdit, TableFreeze] })
		element.parentElement.scrollLeft = 70
		element.parentElement.scrollTop  = 6
		const bounds = element.tBodies[0].rows[0].cells[1].getBoundingClientRect()
		return { click: [bounds.right - 12, bounds.top + 14], frozen: [bounds.left + 15, bounds.top + 14] }
	})
	await page.mouse.click(...position.click)
	await page.locator('div[contenteditable]').waitFor()
	const frozenContent = () => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.textContent, position.frozen)
	assert.equal(await frozenContent(), 'R-1')
	await page.keyboard.type('A')
	assert.equal(await frozenContent(), 'R-1')
	assert.deepEqual(errors, [])
}
finally {
	await browser?.close()
	server.close()
}
