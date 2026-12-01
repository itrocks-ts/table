import Prism from 'prismjs/components/prism-core.min.js'
import { activePlugins }  from './configuration.js'
import { catalog }        from './configuration.js'
import { configuration }  from './configuration.js'
import type { Language }  from './configuration.js'
import 'prismjs/components/prism-clike.min.js'
import 'prismjs/components/prism-javascript.min.js'
import 'prismjs/components/prism-markup.min.js'
import 'prismjs/components/prism-typescript.min.js'

type Editor = {
	onReset: (() => void)[]
	plugins: { TableFeed?: Feed }
}

type Feed = { feed: () => Promise<void>; observer?: IntersectionObserver }

type PluginOption = {
	badge:       HTMLElement,
	children:    HTMLUListElement | null,
	description: HTMLElement,
	input:       HTMLInputElement,
	item:        HTMLLIElement
}

type Preview = { editor: Editor; addLocation?: () => Promise<'added' | 'existing'> }

Prism.manual = true

const selectable = Object.keys(catalog).filter(name => !catalog[name].when)
const parameters = new URLSearchParams(location.search)
const codeLanguageKey = 'programmingLanguage'
const selection  = parameters.get('plugins')?.split(',')

const addLocation    = document.querySelector<HTMLButtonElement>('#add-location')!
const copyButton     = document.querySelector<HTMLButtonElement>('#copy')!
const copyStatus     = document.querySelector<HTMLElement>('#copy-status')!
const dialog         = document.querySelector<HTMLDialogElement>('#equipment-record')!
const error          = document.querySelector<HTMLElement>('#preview-error')!
const explicit       = new Set(selection ? selectable.filter(name => selection.includes(name)) : selectable)
const feedStatus     = document.querySelector<HTMLElement>('#feed-status')!
const options        = new Map<string, PluginOption>()
const reset          = document.querySelector<HTMLButtonElement>('#reset')!
const retryFeed      = document.querySelector<HTMLButtonElement>('#retry-feed')!
const rowCount       = document.querySelector<HTMLElement>('#row-count')!
const source         = document.querySelector<HTMLElement>('#source-code')!
const sourceFile     = document.querySelector<HTMLElement>('#source-file')!
const sourceLanguage = document.querySelector<HTMLFieldSetElement>('#source-language')!
const htmlLanguage   = sourceLanguage.querySelector<HTMLInputElement>('[value=html]')!
const tsLanguage     = sourceLanguage.querySelector<HTMLInputElement>('[value=ts]')!
const toggle         = document.querySelector<HTMLInputElement>('#toggle-plugins')!
const variantLink    = document.querySelector<HTMLAnchorElement>('#variant-link')!
const variantStatus  = document.querySelector<HTMLElement>('#variant-status')!

let variantFeedback: Animation | undefined

let   active   = activePlugins(explicit)
let   partialSelection: ReadonlySet<string> | undefined
let   preview: Preview | undefined
let   revision = 0
let   table    = document.querySelector<HTMLTableElement>('#inventory')!
const original = table.cloneNode(true) as HTMLTableElement
const exampleMarkup = original.outerHTML

function createOptions()
{
	const compatibility = document.querySelector<HTMLUListElement>('#compatibility-options')!
	const plugins       = Object.values(catalog)
	const root          = document.querySelector<HTMLUListElement>('#plugin-options')!
	const support       = new Set(plugins.flatMap(plugin => plugin.needs ?? []))
	const template      = document.querySelector<HTMLTemplateElement>('#plugin-option')!
	for (const name of [
		'TableColumnReorder', 'TableColumnAdd', 'TableColumnResize',
		'TableEdit', 'TableEditLock', 'TableEditMove',
		'TableFreeze', 'TableFreezeInheritBackground', 'TableFreezeInheritBorder', 'TableFeed', 'TableLink',
		'TableColumnReorderFreeze', 'TableEditFreezeHide', 'TableEditFreezeScroll'
	]) {
		const item        = template.content.firstElementChild!.cloneNode(true) as HTMLLIElement
		const badge       = item.querySelector<HTMLElement>('.automatic')!
		const children    = support.has(name) ? document.createElement('ul') : null
		const description = item.querySelector<HTMLElement>('.description')!
		const input       = item.querySelector('input')!
		const label       = item.querySelector<HTMLElement>('.plugin-name')!
		const plugin      = catalog[name]

		badge.id                = `automatic-${name}`
		badge.title             = 'Enabled automatically'
		description.id          = `description-${name}`
		description.textContent = plugin.description
		label.id                = `plugin-${name}`
		label.textContent       = name

		if (plugin.when) {
			badge.textContent = 'Needed'
			label.dataset.compatibility = plugin.initials
			label.replaceChildren(...Array.from(name, letter => {
				if (!plugin.initials.includes(letter)) return letter
				const accent = document.createElement('span')
				accent.className   = 'compatibility-letter'
				accent.textContent = letter
				return accent
			}))
		}

		const initials = new Set(plugins.flatMap(candidate =>
			candidate.when?.includes(name) ? [candidate.initials] : []
		))
		if (initials.size) {
			const marker = document.createElement('sup')
			marker.append(' ')
			for (const code of [...initials].sort()) {
				if (marker.children.length) {
					const separator = document.createElement('span')
					separator.className   = 'compatibility-separator'
					separator.textContent = '+'
					marker.append(separator)
				}
				const reference = document.createElement('span')
				reference.dataset.compatibilityReference = code
				reference.tabIndex    = 0
				reference.textContent = code
				marker.append(reference)
			}
			label.append(marker)
		}

		input.setAttribute('aria-labelledby', label.id)
		if (children) {
			children.setAttribute('aria-labelledby', label.id)
			item.append(children)
		}
		if (plugin.needs) {
			const dependencies = document.createElement('span')
			dependencies.className   = 'visually-hidden'
			dependencies.textContent = ` Requires ${plugin.needs.join(' and ')}.`
			description.append(dependencies)
			item.title = dependencies.textContent.trim()
		}
		if (plugin.when) {
			const condition = document.createElement('span')
			const names     = plugin.when.join(' and ')
			condition.className   = 'visually-hidden'
			condition.textContent = ` Checking enables ${names}. Unchecking disables them and plugins that require them.`
			description.append(condition)
			item.title = condition.textContent.trim()
		}
		input.addEventListener('change', () => {
			if (plugin.when) {
				toggleCompatibility(plugin.when, input.checked)
			}
			else if (!explicit.delete(name)) {
				explicit.add(name)
			}
			updateVariant(true)
			void update()
		})
		options.set(name, { badge, children, description, input, item })
	}
	for (const [name, { item }] of options) {
		const plugin = catalog[name]
		const parent = plugin.needs?.[0]
		const list   = plugin.when ? compatibility : root
		if (parent) {
			options.get(parent)!.children!.append(item)
		}
		else {
			list.append(item)
		}
	}
}

function displayCode()
{
	if (htmlLanguage.checked) {
		sourceFile.textContent = 'table.html'
		source.innerHTML = Prism.highlight(exampleMarkup, Prism.languages.markup, 'markup')
	}
	else {
		const language: Language  = tsLanguage.checked ? 'typescript' : 'javascript'
		const { imports, setup }   = configuration(active, language)
		const binding              = active.has('TableColumnAdd')
			? "\n\ndocument.querySelector('#add-location')?.addEventListener('click', addLocation)"
			: ''
		const code                 = `${imports}\n\n${setup}${binding}\n`
		source.innerHTML             = Prism.highlight(code, Prism.languages[language], language)
		sourceFile.textContent = (language === 'typescript') ? 'table.ts' : 'table.js'
	}
	copyButton.textContent = 'Copy'
	copyStatus.textContent = ''
}

function fitFeedRows(rows: HTMLTableRowElement[])
{
	const headers = Array.from(table.tHead!.rows[0].cells)
	for (const row of rows) {
		const cells = new Map(Array.from(row.cells, cell => [cell.dataset.columnId, cell]))
		row.replaceChildren(...headers.map(header => {
			const id   = header.dataset.columnId
			const cell = cells.get(id)
			if (cell) return cell
			const location = document.createElement('td')
			location.dataset.columnId = id
			location.textContent      = row.dataset.storage ?? ''
			return location
		}))
	}
}

function refreshControls()
{
	const count    = (active.has('TableFeed') && table.dataset.feed) ? 16 : table.tBodies[0].rows.length
	const location = table.tHead!.querySelector('[data-column-id="location"]')
	addLocation.hidden       = !preview?.addLocation
	addLocation.textContent  = location ? 'Show Location' : 'Add Location'
	rowCount.textContent     = `${count} ${count === 1 ? 'item' : 'items'}`
	for (const button of table.querySelectorAll<HTMLButtonElement>('[data-record]')) {
		button.disabled = !active.has('TableLink')
	}
}

function showFeedStatus(status: '' | 'loading' | 'error')
{
	feedStatus.textContent =
		(status === 'loading') ? 'Loading…' :
		(status === 'error')   ? 'More items could not be loaded.' :
		''
	retryFeed.hidden = status !== 'error'
}

function showRecord(reference: string)
{
	const row = Array.from(table.tBodies[0].rows).find(row => row.dataset.equipment === reference)
	if (!row || dialog.open) return
	const button           = row.querySelector<HTMLButtonElement>('[data-record]')
	const displayReference = row.querySelector('[data-column-id="reference"]')?.textContent?.trim() || reference
	const name             = row.querySelector('[data-column-id="name"]')?.textContent

	dialog.querySelector('#equipment-title')!.textContent     = name || 'Equipment details'
	dialog.querySelector('#equipment-reference')!.textContent = displayReference
	dialog.querySelector('#equipment-note')!.textContent      = row.dataset.note ?? ''
	button?.setAttribute('aria-label', `View details for ${displayReference}`)
	button?.focus({ preventScroll: true })
	dialog.showModal()
}

function toggleCompatibility(requirements: readonly string[], checked: boolean)
{
	if (checked) {
		for (const name of requirements) {
			if (!active.has(name)) {
				explicit.add(name)
			}
		}
		return
	}

	for (const name of explicit) {
		const enabled = activePlugins(new Set([name]))
		if (requirements.some(requirement => enabled.has(requirement))) {
			explicit.delete(name)
		}
	}
}

function togglePlugins()
{
	const count = active.size
	const all   = count === options.size
	if (count && !all) {
		partialSelection = new Set(explicit)
	}
	const selection =
		all ? [] :
		(!count && partialSelection) ? partialSelection :
		selectable
	explicit.clear()
	for (const name of selection) {
		explicit.add(name)
	}
	updateVariant(true)
	void update()
}

function updateVariant(syncLocation = false)
{
	const plugins = [...explicit].sort().join(',')
	const url     = new URL(variantLink.href)
	url.searchParams.set('plugins', plugins)
	url.searchParams.delete('lang')
	variantLink.href = url.href
	if (!syncLocation) return

	const page = new URL(location.href)
	page.searchParams.set('plugins', plugins)
	page.searchParams.delete('lang')
	history.replaceState(history.state, '', page)
	window.frameElement?.dispatchEvent(new CustomEvent('demo-variant', {
		detail: { hash: url.hash, search: page.search }
	}))
}

async function copyVariant(event: MouseEvent)
{
	if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
	event.preventDefault()
	let message
	try {
		await navigator.clipboard.writeText(variantLink.href)
		message = 'Link copied'
	}
	catch {
		message = 'Could not copy the link'
	}
	variantFeedback?.cancel()
	variantStatus.textContent = message
	variantFeedback = variantStatus.animate([{ opacity: 1 }, { opacity: 0 }], {
		delay: 3000, duration: 180, fill: 'both'
	})
	variantFeedback.onfinish = () => { variantStatus.textContent = '' }
}

async function update(restore = false)
{
	const current = ++ revision
	active = activePlugins(explicit)
	toggle.checked       = active.size === options.size
	toggle.indeterminate = (active.size > 0) && !toggle.checked
	for (const [name, { badge, description, input }] of options) {
		const automatic = active.has(name) && !explicit.has(name)
		input.checked = active.has(name)
		badge.hidden  = !automatic
		input.setAttribute('aria-describedby', automatic ? `${description.id} ${badge.id}` : description.id)
	}
	displayCode()
	error.hidden         = true
	addLocation.disabled = true
	const { imports, setup } = configuration(active)
	const addition           = active.has('TableColumnAdd') ? ', addLocation' : ''
	const script             = `${imports}\nexport function mount() {\n${setup}\nreturn { editor${addition} }\n}`
	const url                = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }))
	try {
		const { mount }: { mount: () => Preview } = await import(url)
		if (current !== revision) return
		preview?.editor.plugins.TableFeed?.observer?.disconnect()
		for (const cleanup of preview?.editor.onReset ?? []) {
			cleanup.call(preview!.editor)
		}
		const left        = restore ? 0 : table.scrollLeft
		const top         = restore ? 0 : table.scrollTop
		const replacement = (restore ? original : table).cloneNode(true) as HTMLTableElement
		replacement.classList.remove('collapsed')
		replacement.removeAttribute('aria-busy')
		for (const [attribute, plugin] of [
			['data-edit', 'TableEdit'],
			['data-link-enabled', 'TableLink'],
			['data-lock-enabled', 'TableEditLock'],
			['data-reorder', 'TableColumnReorder'],
			['data-reorder-freeze', 'TableColumnReorderFreeze']
		]) {
			replacement.toggleAttribute(attribute, active.has(plugin))
		}
		table.replaceWith(replacement)
		table = replacement
		const mounted = mount()
		const feed    = mounted.editor.plugins.TableFeed
		showFeedStatus('')
		if (feed) {
			watchFeed(feed, replacement)
		}
		table.addEventListener('equipment-open', event => showRecord((event as CustomEvent<string>).detail))
		table.addEventListener('table-feed', event => {
			feed?.observer?.disconnect()
			if (event.currentTarget !== table) return
			const { rows } = (event as CustomEvent<{ rows: HTMLTableRowElement[] }>).detail
			if (!table.dataset.feed) {
				for (const row of rows) {
					row.remove()
				}
				return
			}
			fitFeedRows(rows)
			delete table.dataset.feed
			refreshControls()
		})
		preview          = mounted
		table.scrollLeft = left
		table.scrollTop  = top
		refreshControls()
	}
	catch (exception) {
		if (current !== revision) return
		error.textContent = 'Could not apply the table configuration.'
		error.hidden      = false
		console.error(exception)
	}
	finally {
		URL.revokeObjectURL(url)
		if (current === revision) {
			addLocation.disabled = false
			copyButton.disabled  = false
			reset.disabled       = false
			sourceLanguage.disabled = false
		}
	}
}

function watchFeed(feed: Feed, element: HTMLTableElement)
{
	const load = feed.feed.bind(feed)
	feed.feed = async () => {
		if ((element !== table) || !element.dataset.feed || element.hasAttribute('aria-busy')) return
		feed.observer?.disconnect()
		element.setAttribute('aria-busy', 'true')
		showFeedStatus('loading')
		try {
			await load()
			if (element === table) {
				showFeedStatus(element.dataset.feed ? 'error' : '')
			}
		}
		catch {
			if (element === table) {
				showFeedStatus('error')
			}
		}
		finally {
			element.removeAttribute('aria-busy')
		}
	}
}

addLocation.addEventListener('click', async () => {
	const current = revision
	try {
		await preview?.addLocation?.()
		if (current === revision) {
			refreshControls()
		}
	}
	catch (exception) {
		if (current !== revision) return
		error.textContent = 'Could not add the Location column.'
		error.hidden      = false
		console.error(exception)
	}
})

copyButton.addEventListener('click', async () => {
	try {
		await navigator.clipboard.writeText(source.textContent ?? '')
		copyButton.textContent = 'Copied'
		copyStatus.textContent = 'Code copied to the clipboard.'
	}
	catch {
		const selection = window.getSelection()
		selection?.selectAllChildren(source)
		copyStatus.textContent = 'The code is selected. Use the copy shortcut.'
	}
})

reset.addEventListener('click', () => void update(true))
retryFeed.addEventListener('click', () => {
	table.focus({ preventScroll: true })
	void preview?.editor.plugins.TableFeed?.feed()
})

function applyCodeLanguage(value: string | null)
{
	const selected = ((value === 'ts') || (value === 'html')) ? value : 'js'
	for (const option of sourceLanguage.querySelectorAll<HTMLInputElement>('input')) {
		option.checked = option.value === selected
	}
}

function readCodeLanguage()
{
	try {
		applyCodeLanguage(localStorage.getItem(codeLanguageKey))
	}
	catch {
		// Use the current selection when browser storage is unavailable.
	}
}

sourceLanguage.addEventListener('change', event => {
	if (!(event.target instanceof HTMLInputElement)) return
	try {
		localStorage.setItem(codeLanguageKey, event.target.value)
	}
	catch {
		// The selector still works when browser storage is unavailable.
	}
	displayCode()
})
window.addEventListener('storage', event => {
	if ((event.storageArea !== localStorage) || ((event.key !== codeLanguageKey) && (event.key !== null))) return
	readCodeLanguage()
	displayCode()
})

createOptions()
toggle.addEventListener('change', togglePlugins)
variantLink.addEventListener('click', copyVariant)
readCodeLanguage()
updateVariant(parameters.has('lang'))
void update()
