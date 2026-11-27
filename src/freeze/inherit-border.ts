import { Plugin }                 from '../../../plugin/plugin.js'
import { TableFreeze }            from '../freeze.js'
import { HTMLTableFreezeElement } from '../freeze.js'
import { Table }                  from '../table.js'

/**
 * This plugin has no use and no effect if your table has border-collapse: separate (default)
 */
export class TableFreezeInheritBorder extends Plugin<Table>
{

	init()
	{
		const tableFreeze = this.of.plugins.TableFreeze as TableFreeze
		const tableStyle  = getComputedStyle(this.of.element)
		if (tableStyle.borderCollapse !== 'collapse') return

		const superPosition  = tableFreeze.position
		tableFreeze.position = (position, counter, colCell, side) => superPosition.call(
			this.of.plugins.TableFreeze, this.position(position, counter, colCell, side), counter, colCell, side
		)
		if (tableStyle.borderCollapse !== 'collapse') return

		const table = this.of

		// table
		table.styleSheet.push(`
			${table.selector} {
				border-collapse: separate;
				border-spacing: 0;
			}
		`)
		// columns
		let rightSelector = ''
		if (tableFreeze.rightColumnCount) {
			rightSelector = `:not(:nth-last-child(${tableFreeze.rightColumnCount}))`
			table.styleSheet.push(`
				${table.selector} > * > tr > :nth-last-child(${tableFreeze.rightColumnCount + 1}) {
					border-right-width: 0;
				}
			`)
		}
		table.styleSheet.push(`
			${table.selector} > * > tr > :not(:first-child)${rightSelector} {
				border-left-width: 0;
			}
		`)
		// rows
		if (table.element.tHead?.rows.length) {
			table.styleSheet.push(`
				${table.selector} > tbody > tr > *,
				${table.selector} > thead > tr:not(:first-child) > * {
					border-top-width: 0;
				}
			`)
		}
		else {
			table.styleSheet.push(`
				${table.selector} > tbody > tr:not(:first-child) > * {
					border-top-width: 0;
				}
			`)
		}
		if (table.element.tFoot?.rows.length) {
			table.styleSheet.push(`
				${table.selector} > tbody > tr:last-child > *,
				${table.selector} > tfoot > tr:not(:last-child) > * { 
					border-bottom-width: 0;
				}
			`)
		}
		// Measure offsets with the same border layout used for later refreshes.
		if (tableFreeze.columns) {
			tableFreeze.refresh()
		}
	}

	position(position: number, counter: number, colCell: HTMLTableFreezeElement, side: 'bottom'|'left'|'right'|'top')
	{
		const width = parseFloat(getComputedStyle(colCell).borderWidth) / 2
		const shift = (counter > 1) ? width : -width
		position += (side === 'bottom') || (side === 'right')
			? Math.ceil(shift)
			: Math.floor(shift)
		return position
	}

}
