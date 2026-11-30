import { Plugin }        from '../../plugin/plugin.js'
import { PluginOptions } from '../../plugin/plugin.js'
import { TableFreeze }   from './freeze.js'
import { Table }         from './table.js'

export type ColumnWidth = number | 'auto'

type ColumnId = HTMLTableCellElement | string
type Resize = {
	direction: number
	header:    HTMLTableCellElement
	id:        number
	original:  ColumnWidth
	start:     number
	width:     number
}

const edgeSize = 6
const minimumWidth = 32

export class TableColumnResize extends Plugin<Table, TableColumnResizeOptions>
{

	private active?: Resize
	private hovered?: HTMLTableCellElement
	private rule = ''
	private suppressClick = false
	private widths = new Map<ColumnId, ColumnWidth>()

	defaultOptions()
	{
		return new TableColumnResizeOptions()
	}

	private finish(commit: boolean)
	{
		const resize = this.active
		if (!resize) return
		this.active        = undefined
		this.suppressClick = true
		this.of.element.classList.remove('column-resize-active')
		if (resize.header.hasPointerCapture(resize.id)) {
			resize.header.releasePointerCapture(resize.id)
		}
		if (!commit) {
			this.setWidth(resize.header, resize.original)
		}
		else {
			this.notify(resize.header, resize.original)
		}
	}

	private headers()
	{
		return Array.from(this.of.element.tHead?.rows[0]?.cells ?? [])
	}

	private hit(event: MouseEvent)
	{
		const target = event.target
		if (!(target instanceof Element) || target.closest('a, button, input, select, textarea, [contenteditable]'))
			return undefined
		const header = target.closest<HTMLTableCellElement>('th, td')
		if (!header || (header.parentElement !== this.of.element.tHead?.rows[0])) return undefined
		if (!this.isResizable(header)) return undefined
		const rect = header.getBoundingClientRect()
		const edge = (getComputedStyle(header).direction === 'rtl') ? rect.left : rect.right
		if (
			(Math.abs(event.clientX - edge) <= edgeSize)
			&& (event.clientY >= rect.top)
			&& (event.clientY < rect.bottom)
			&& (this.options.isInResizeZone?.(header, event.clientY) ?? true)
		) {
			return header
		}
		return undefined
	}

	private identify(header: HTMLTableCellElement): ColumnId
	{
		return this.options.identify?.(header) ?? header
	}

	init()
	{
		const table = this.of
		const element = table.element
		const capture = { capture: true }
		if (!table.plugins.TableColumnReorder) {
			// Reserve horizontal touch gestures for resizing before the pointer goes down.
			table.styleSheet.push(`
				${table.selector} > thead > tr:first-child > :is(th, td):not([data-freeze]) {
					touch-action: pan-y pinch-zoom;
				}
			`)
		}
		this.widths.clear()
		this.sync()
		const observer = new MutationObserver(records => {
			if (!records.some(({ target }) =>
				(target === element) || (target === element.tHead) || (target.parentNode === element.tHead)
			)) return
			if (this.active && !element.contains(this.active.header)) {
				this.finish(false)
			}
			this.sync()
		})
		observer.observe(element, { childList: true, subtree: true })
		table.addEventListener(element, 'pointerdown', event => this.start(event), capture)
		table.addEventListener(element, 'pointermove', event => {
			const resize = this.active
			if (!resize) {
				this.markHovered(this.hit(event))
				return
			}
			if (resize.id !== event.pointerId) return
			event.preventDefault()
			const delta = Math.round((event.clientX - resize.start) * resize.direction)
			const width = delta ? Math.max(minimumWidth, resize.width + delta) : resize.original
			this.setWidth(resize.header, width)
		}, capture)
		table.addEventListener(element, 'pointerleave', () => this.markHovered())
		table.addEventListener(element, 'pointerup', event => {
			if (event.pointerId !== this.active?.id) return
			event.stopImmediatePropagation()
			this.finish(true)
		}, capture)
		for (const type of ['pointercancel', 'lostpointercapture'] as const) {
			table.addEventListener(element, type, event => {
				if (event.pointerId === this.active?.id) {
					this.finish(false)
				}
			}, capture)
		}
		table.addEventListener(element, 'click', event => {
			if (!event.detail || (!this.suppressClick && !this.hit(event))) return
			this.suppressClick = false
			event.preventDefault()
			event.stopImmediatePropagation()
		}, capture)
		table.addEventListener(element, 'dblclick', event => {
			const header = this.hit(event)
			if (!header) return
			event.preventDefault()
			event.stopImmediatePropagation()
			const previous = this.width(header)
			this.setWidth(header, 'auto')
			this.markHovered(this.hit(event))
			this.notify(header, previous)
		}, capture)
		table.onReset.push(() => {
			observer.disconnect()
			this.finish(false)
			this.markHovered()
			this.rule = ''
			this.suppressClick = false
		})
	}

	private isResizable(header: HTMLTableCellElement)
	{
		if (
			header.hidden || header.hasAttribute('data-freeze')
			|| header.classList.contains('column-add-provisional') || header.classList.contains('column-remove-highlight')
			|| !(this.options.isResizable?.(header) ?? true)
		) return false
		const columns = this.of.element.querySelectorAll(':scope > colgroup > col')
		return !columns[header.cellIndex]?.hasAttribute('data-freeze')
	}

	private markHovered(header?: HTMLTableCellElement)
	{
		if (this.hovered === header) return
		this.hovered?.classList.remove('column-resize-hover')
		header?.classList.add('column-resize-hover')
		this.hovered = header
	}

	private notify(header: HTMLTableCellElement, previous: ColumnWidth)
	{
		const width = this.width(header)
		if (width !== previous) {
			this.options.onChange?.(header, width)
		}
	}

	setWidth(header: HTMLTableCellElement, width: ColumnWidth)
	{
		const id = this.identify(header)
		if (!this.widths.has(id) || (this.widths.get(id) === width)) return
		if ((width !== 'auto') && (!Number.isSafeInteger(width) || (width <= 0))) return
		this.widths.set(id, width)
		this.sync()
	}

	private start(event: PointerEvent)
	{
		this.suppressClick = false
		if (this.active || !event.isPrimary || (event.button !== 0)) return
		const header = this.hit(event)
		if (!header) return
		event.preventDefault()
		event.stopImmediatePropagation()
		header.setPointerCapture(event.pointerId)
		this.active = {
			direction: (getComputedStyle(header).direction === 'rtl') ? -1 : 1,
			header,
			id: event.pointerId,
			original: this.width(header),
			start: event.clientX,
			width: Math.round(header.getBoundingClientRect().width)
		}
		this.of.element.classList.add('column-resize-active')
	}

	private sync()
	{
		const headers = this.headers()
		const widths = new Map<ColumnId, ColumnWidth>()
		const rules: string[] = []
		for (const header of headers) {
			const id = this.identify(header)
			const stored = Number(header.dataset.columnWidth)
			const width = this.widths.get(id)
				?? ((Number.isSafeInteger(stored) && (stored > 0)) ? stored : 'auto')
			widths.set(id, width)
			if (width === 'auto') {
				delete header.dataset.columnWidth
				continue
			}
			header.dataset.columnWidth = String(width)
			const column = `:is(th, td):nth-child(${header.cellIndex + 1}):not(.column-remove-highlight)`
			rules.push(`${this.of.selector} > :is(thead, tbody, tfoot) > tr > ${column} {
				box-sizing: border-box;
				width: ${width}px;
				min-width: ${width}px;
				max-width: ${width}px;
				overflow: hidden;
				text-overflow: ellipsis;
			}`)
		}
		this.widths = widths
		const rule = rules.join('\n')
		if (rule === this.rule) return
		const styles = this.of.styleSheet
		const previous = styles.indexOf(this.rule)
		if (previous >= 0) {
			styles.splice(previous, 1)
		}
		this.rule = rule
		if (rule) {
			styles.push(rule)
		}
		const freeze = this.of.plugins.TableFreeze
		if (freeze instanceof TableFreeze && freeze.columns) {
			freeze.refresh()
		}
		this.of.refreshStyleSheets()
	}

	private width(header: HTMLTableCellElement): ColumnWidth
	{
		return this.widths.get(this.identify(header)) ?? 'auto'
	}

}

export class TableColumnResizeOptions extends PluginOptions
{
	identify?:       (header: HTMLTableCellElement) => string | undefined
	isInResizeZone?: (header: HTMLTableCellElement, clientY: number) => boolean
	isResizable?:    (header: HTMLTableCellElement) => boolean
	onChange?:       (header: HTMLTableCellElement, width: ColumnWidth) => void
}
