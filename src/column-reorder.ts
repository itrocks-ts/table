import { Plugin }             from '../../plugin/plugin.js'
import { PluginOptions }      from '../../plugin/plugin.js'
import { notifyColumnChange } from './column-change.js'
import { TableFreeze }        from './freeze.js'
import { Table }              from './table.js'

export type ColumnDragOptions = { adding?: boolean; onReveal?(): void; removal?: boolean }
export type PointerSample = { pointerId: number; pointerType: string; clientX: number; clientY: number }
export interface ExternalColumnOperation
{
	cancel(): void
	finish(sample: PointerSample): boolean
	hold(sample: PointerSample): boolean
	move(sample: PointerSample): void
}

type Direction = -1 | 0 | 1

interface Drag extends Press
{
	adding:    boolean
	cells:     HTMLTableCellElement[]
	col?:      HTMLTableColElement
	direction: Direction
	external:  boolean
	index:     number
	initial:   number
	maximum:   number
	minimum:   number
	onReveal?: () => void
	removal:   boolean
	remove:    boolean
	rows:      HTMLTableRowElement[]
	scroll?:   HTMLElement
	time?:     number
	x:         number
	y:         number
}

interface Press
{
	header: HTMLTableCellElement
	id:     number
	origin: number
	y:      number
}

let activeDrag: TableColumnReorder | undefined

const clamp          = (value: number) => Math.max(0, Math.min(1, value))
const maxScrollSpeed = 800
const scrollZone     = 50

export class TableColumnReorder extends Plugin<Table, TableColumnReorderOptions>
{
	protected drag?:  Drag
	protected frame?: number
	protected press?: Press
	protected suppressClick = false

	protected animate(time: number)
	{
		this.frame = undefined
		const drag = this.drag!
		this.updateState(drag)
		if (drag.header.hidden) return
		const pointerDirection = drag.direction
		drag.direction         = 0
		const scrollDirection  = this.scroll(drag, time)
		if (scrollDirection) this.requestFrame()
		const direction = pointerDirection || scrollDirection
		const target    = this.target(drag, direction)
		if (target !== drag.index) this.move(drag, target)
	}

	/** The source owns pointer capture; this operation owns target geometry and rollback. */
	beginExternal(
		header: HTMLTableCellElement, sample: PointerSample, options: ColumnDragOptions = {}
	): ExternalColumnOperation
	{
		if (activeDrag || this.press) throw new Error('A column interaction is active')
		this.start({ header, id: sample.pointerId, origin: header.getBoundingClientRect().left, y: sample.clientY },
			sample.clientX, sample.clientY, true, options)
		const drag = this.drag
		if (!drag) throw new Error('Column cannot be reordered')
		let held = false
		const live = () => this.drag === drag
		const move = (point: PointerSample) => {
			if (!live() || held || point.pointerId !== drag.id) return
			this.updatePointer(point.clientX, point.clientY)
		}
		const hold = (point: PointerSample) => {
			if (!live() || point.pointerId !== drag.id) return false
			move(point)
			if (this.frame !== undefined) cancelAnimationFrame(this.frame)
			this.frame = undefined
			this.animate(performance.now())
			if (this.frame !== undefined) cancelAnimationFrame(this.frame)
			this.frame = undefined
			held = true
			return (options.removal || !drag.remove) && this.of.element.isConnected
		}
		return {
			cancel: () => { if (live()) this.finish(false) },
			finish: point => {
				const accepted = hold(point)
				if (live()) this.finish(accepted)
				return accepted
			},
			hold,
			move
		}
	}

	defaultOptions()
	{
		return new TableColumnReorderOptions()
	}

	/** Move a column inside its existing reorderable boundaries, without committing a header gesture. */
	moveColumn(header: HTMLTableCellElement, targetIndex: number)
	{
		if (!Number.isFinite(targetIndex)) throw new Error('Column index must be finite')
		if (this.drag || this.press) throw new Error('A header interaction is active')
		const headers = Array.from(this.triggerRow().cells)
		const index   = headers.indexOf(header)
		if ((index < 0) || !(this.options.isReorderable?.(header) ?? true)) return
		let maximum = index
		let minimum = index
		while ((maximum < headers.length - 1) && (this.options.isReorderable?.(headers[maximum + 1]) ?? true)) maximum ++
		while ((minimum > 0) && (this.options.isReorderable?.(headers[minimum - 1]) ?? true)) minimum --
		this.moveCells(index, Math.max(minimum, Math.min(maximum, Math.trunc(targetIndex))))
	}

	/** Remove a reorderable column without committing a header gesture or invoking its callbacks. */
	removeColumn(header: HTMLTableCellElement): boolean
	{
		if (this.drag || this.press) {
			throw new Error('A header interaction is active')
		}
		if ((header.parentElement !== this.triggerRow()) || !(this.options.isReorderable?.(header) ?? true)) return false
		const index  = header.cellIndex
		const column = this.of.element.querySelectorAll<HTMLTableColElement>(':scope > colgroup > col')[index]

		this.removeCells(index, column)
		return true
	}

	private removeCells(index: number, column?: HTMLTableColElement)
	{
		const cells = this.rows().map(row => row.cells[index]).filter(Boolean)
		for (const cell of cells) {
			cell.remove()
		}
		column?.remove()
		notifyColumnChange(this.of.element, cells)
	}

	/** Retain the active gesture when asynchronous rendering replaces one of its cells. */
	replaceCell(previous: HTMLTableCellElement, replacement: HTMLTableCellElement)
	{
		if (this.press?.header === previous) this.press.header = replacement
		if (this.drag) {
			if (this.drag.header === previous) this.drag.header = replacement
			this.drag.cells = this.drag.cells.map(cell => cell === previous ? replacement : cell)
			for (const name of ['adding', 'column-reorder', 'moving', 'removing']) {
				if (previous.classList.contains(name)) replacement.classList.add(name)
			}
		}
		previous.replaceWith(replacement)
	}

	protected finish(commit: boolean)
	{
		this.press = undefined
		if (this.frame !== undefined) {
			cancelAnimationFrame(this.frame)
		}
		this.frame = undefined
		const drag = this.drag
		if (!drag) return
		const changed = drag.index !== drag.initial
		if (!commit && changed) this.move(drag, drag.initial)
		const removed = (commit && drag.remove) || (!commit && drag.adding)
		if (removed) {
			this.removeCells(drag.index, drag.col)
		}
		for (const cell of drag.cells) {
			cell.classList.remove('adding', 'column-reorder', 'moving', 'removing')
		}
		document.documentElement.classList.remove('column-reorder')
		activeDrag = undefined
		this.drag  = undefined
		if (!drag.external && this.of.element.hasPointerCapture(drag.id)) this.of.element.releasePointerCapture(drag.id)
		if (removed) {
			this.options.onRemove?.(drag.header)
		}
		else if (commit && changed && !drag.external) {
			this.options.onReorder?.(drag.header)
		}
	}

	init()
	{
		const table   = this.of

		const section = table.element.tHead?.rows.length ? 'thead' : 'tbody:first-of-type'
		// Reserve both axes before pointerdown, including vertical drags used to remove a column.
		table.styleSheet.push(`
			${table.selector} > ${section} > tr:first-child > :is(th, td) {
				touch-action: none;
				-webkit-user-select: none;
				user-select: none;
			}
		`)

		table.addEventListener(table.element, 'click', event => {
			if (!this.suppressClick || (event.detail === 0)) return
			this.suppressClick = false
			event.preventDefault()
			event.stopImmediatePropagation()
		}, { capture: true })
		table.addEventListener(document, 'keydown', event => {
			if ((event.key !== 'Escape') || !this.drag || this.drag.external) return
			event.preventDefault()
			this.finish(false)
		}, { capture: true })
		table.addEventListener(table.element, 'lostpointercapture', event => {
			if (event.target === table.element) this.onPointer(event)
		})
		table.addEventListener(document,      'pointercancel', event => this.onPointer(event), { capture: true })
		table.addEventListener(table.element, 'pointerdown',   event => this.onPointer(event))
		table.addEventListener(document,      'pointermove',   event => this.onPointer(event), { capture: true })
		table.addEventListener(document,      'pointerup',     event => this.onPointer(event), { capture: true })

		table.onReset.push(() => {
			this.finish(false)
			this.suppressClick = false
		})
	}

	protected move(drag: Drag, targetIndex: number)
	{
		this.moveCells(drag.index, targetIndex, drag.external ? drag.rows : undefined)
		drag.index = targetIndex
		this.updateState(drag)
	}

	protected moveCells(index: number, targetIndex: number, rows = this.rows())
	{
		if (index === targetIndex) return
		const after = index < targetIndex
		for (const row of rows) {
			const cell   = row.cells[index]
			const target = row.cells[targetIndex]
			after ? target.after(cell) : target.before(cell)
		}
		const columns = this.of.element.querySelectorAll<HTMLTableColElement>(':scope > colgroup > col')
		if (columns[index]) {
			const target = columns[targetIndex]
			after ? target.after(columns[index]) : target.before(columns[index])
		}
		const freeze = this.of.plugins?.TableFreeze
		if (
			(freeze instanceof TableFreeze)
			&& ((Math.min(index, targetIndex) <= freeze.leftColumnCount)
				|| (Math.max(index, targetIndex) >= (this.triggerRow().cells.length - 1 - freeze.rightColumnCount)))
		) {
			freeze.refresh()
			this.of.refreshStyleSheets()
		}
	}

	protected onPointer(event: PointerEvent)
	{
		if (event.type === 'pointerdown') {
			if (activeDrag || this.press || !event.isPrimary || (event.button !== 0)) return
			this.suppressClick = false
			const header = (event.target as Element).closest<HTMLTableCellElement>('th, td')
			if (!header || (header.parentElement !== this.triggerRow())) return
			this.press = { header, id: event.pointerId, origin: event.clientX, y: event.clientY }
			return
		}

		if (this.drag?.external) return
		const state = this.drag ?? this.press
		if (!state || (event.pointerId !== state.id)) return
		if ((event.type === 'pointercancel') || (event.type === 'lostpointercapture')) {
			this.finish(false)
			return
		}
		if (event.type === 'pointerup') {
			if (!this.drag) {
				this.press = undefined
				return
			}
			event.preventDefault()
			this.updatePointer(event.clientX, event.clientY)
			if (this.frame !== undefined) {
				cancelAnimationFrame(this.frame)
				this.frame = undefined
				this.animate(performance.now())
			}
			this.finish(true)
			return
		}

		if (!this.drag) {
			if (Math.hypot(event.clientX - state.origin, event.clientY - state.y) < this.options.threshold) return
			this.press = undefined
			this.start(state, event.clientX, event.clientY)
		}
		if (!this.drag) return
		event.preventDefault()
		this.updatePointer(event.clientX, event.clientY)
	}

	protected requestFrame()
	{
		if (this.frame === undefined) this.frame = requestAnimationFrame(time => this.animate(time))
	}

	protected rows()
	{
		return Array.from(this.of.element.rows)
	}

	protected scroll(drag: Drag, time: number): Direction
	{
		const container = drag.scroll
		if (!container) return 0
		const rect      = container.getBoundingClientRect()
		const left      = clamp((rect.left + scrollZone - drag.x) / scrollZone)
		const right     = clamp((drag.x - rect.right + scrollZone) / scrollZone)
		const speed     = right - left
		const direction = Math.sign(speed) as Direction
		if (!direction) {
			drag.time = undefined
			return 0
		}

		const previousTime = drag.time
		drag.time          = time
		if (previousTime === undefined) return direction
		const previousScroll  = container.scrollLeft
		container.scrollLeft += speed * maxScrollSpeed * (time - previousTime) / 1000
		if (container.scrollLeft !== previousScroll) return direction
		drag.time = undefined
		return 0
	}

	scrollContainer()
	{
		for (let element: HTMLElement | null = this.of.element; element; element = element.parentElement) {
			if (
				['auto', 'overlay', 'scroll'].includes(getComputedStyle(element).overflowX)
				&& (element.scrollWidth > element.clientWidth)
			) {
				return element
			}
		}
		return undefined
	}

	protected start(press: Press, x: number, y: number, external = false, options: ColumnDragOptions = {})
	{
		if (activeDrag) return
		const headers     = Array.from(this.triggerRow().cells)
		const initial     = headers.indexOf(press.header)
		const rows        = this.rows()
		const columns     = this.of.element.querySelectorAll<HTMLTableColElement>(':scope > colgroup > col')
		const reorderable = headers.map(header => (external || !header.classList.contains('column-add-provisional'))
			&& (this.options.isReorderable?.(header) ?? true))
		if (!reorderable[initial]) return
		let maximum = initial
		let minimum = initial
		while ((maximum < headers.length - 1) && reorderable[maximum + 1]) maximum ++
		while ((minimum > 0) && reorderable[minimum - 1]) minimum --
		if (!external) this.of.element.setPointerCapture(press.id)

		const drag: Drag = {
			...press,
			adding: options.adding ?? false,
			onReveal: options.onReveal,
			removal: options.removal ?? !external,
			external,
			cells:     rows.map(row => row.cells[initial]),
			col:       columns[initial],
			direction: Math.sign(x - press.origin) as Direction,
			index:     initial,
			initial,
			maximum,
			minimum,
			remove: false,
			rows,
			scroll: this.scrollContainer(),
			x,
			y
		}
		this.drag  = drag
		activeDrag = this
		// Keep suppression until the compatibility click arrives, even if touch delays it.
		this.suppressClick = !external
		document.documentElement.classList.add('column-reorder')
		for (const cell of drag.cells) cell.classList.add('column-reorder')
		this.updateState(drag)
		this.requestFrame()
	}

	protected target(drag: Drag, direction: Direction)
	{
		if (!direction) return drag.index
		const headers = Array.from(this.triggerRow().cells)
		const hovered = headers.slice(drag.minimum, drag.maximum + 1)
			.find(header => drag.x < header.getBoundingClientRect().right) ?? headers[drag.maximum]
		if (hovered === drag.header) return drag.index
		let index = headers.indexOf(hovered)
		// Removing the source shifts the hovered column's index when it was to its right.
		if (drag.index < index) index --
		if (direction > 0) index ++
		return index
	}

	protected triggerRow()
	{
		return this.of.element.tHead?.rows[0] ?? this.of.element.tBodies[0]?.rows[0]
	}

	protected bounds(drag: Drag)
	{
		const rect = this.of.element.getBoundingClientRect()
		const headers = this.triggerRow().cells
		const first = drag.header.hidden ? rect : headers[drag.minimum].getBoundingClientRect()
		const last = drag.header.hidden ? rect : headers[drag.maximum].getBoundingClientRect()
		const viewport = drag.external ? drag.scroll?.getBoundingClientRect() : undefined
		return {
			left: Math.max(rect.left, first.left, headers[drag.minimum - 1]?.getBoundingClientRect().right ?? rect.left,
				viewport?.left ?? rect.left),
			right: Math.min(rect.right, last.right, headers[drag.maximum + 1]?.getBoundingClientRect().left ?? rect.right,
				viewport?.right ?? rect.right),
			top: Math.max(rect.top, viewport?.top ?? rect.top),
			bottom: Math.min(rect.bottom, viewport?.bottom ?? rect.bottom)
		}
	}

	protected updateState(drag: Drag)
	{
		if (drag.header.hidden) {
			const table = this.of.element
			if (table.contains(table.ownerDocument.elementFromPoint(drag.x, drag.y))) {
				for (const cell of drag.cells) cell.hidden = false
				if (drag.col) drag.col.hidden = false
				drag.onReveal?.()
				drag.scroll = this.scrollContainer()
			}
		}
		if (this.options.onRemove || drag.external) {
			const rect = this.bounds(drag)
			drag.remove = (drag.x < rect.left) || (drag.x > rect.right) || (drag.y < rect.top) || (drag.y > rect.bottom)
		}
		for (const cell of drag.cells) {
			cell.classList.toggle('adding', drag.adding && !drag.remove)
			cell.classList.toggle('removing', drag.remove && drag.removal)
			cell.classList.toggle('moving', !drag.adding && !drag.remove && (drag.index !== drag.initial)
				&& !drag.header.classList.contains('column-add-provisional'))
		}
	}

	protected updatePointer(x: number, y: number)
	{
		const drag = this.drag!
		if ((x === drag.x) && (y === drag.y)) return
		drag.direction = Math.sign(x - drag.x) as Direction
		drag.x         = x
		drag.y         = y
		this.updateState(drag)
		this.requestFrame()
	}

}

export class TableColumnReorderOptions extends PluginOptions
{
	isReorderable?: (header: HTMLTableCellElement) => boolean
	onRemove?:      (header: HTMLTableCellElement) => void
	onReorder?:     (header: HTMLTableCellElement) => void
	threshold = 10
}
