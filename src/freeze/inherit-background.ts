import { TableFreeze } from '../freeze.js'

/**
 * This plugin has no use and no effect if your table has border-collapse: collapse
 */
export class TableFreezeInheritBackground extends TableFreeze
{
	tableStyle!: CSSStyleDeclaration
	private rule = ''

	init()
	{
		const freeze = this.of.plugins.TableFreeze
		this.tableStyle = getComputedStyle(this.of.element)

		if (freeze instanceof TableFreeze) {
			const init = freeze.init
			freeze.init = () => {
				init.call(freeze)
				this.applyBackground(freeze.leftColumnCount, freeze.rightColumnCount)
			}
			this.of.onReset.push(() => { freeze.init = init })
			if (!freeze.columns) return
			this.applyBackground(freeze.leftColumnCount, freeze.rightColumnCount)
		}
		else {
			this.applyBackground(0, 0)
		}
	}

	private applyBackground(leftColumnCount: number, rightColumnCount: number)
	{
		const table    = this.of
		const previous = table.styleSheet.indexOf(this.rule)
		if (previous !== -1) {
			table.styleSheet.splice(previous, 1)
		}
		this.rule = ''
		if (this.tableStyle.borderCollapse !== 'separate') return

		if (this.tableStyle.backgroundColor.replaceAll(' ', '').endsWith(',0)')) return
		const borderSpacing = parseFloat(this.tableStyle.borderSpacing)
		if (!borderSpacing) return

		const selectors: string[] = []
		for (let child = 1; child <= leftColumnCount; child ++) {
			selectors.push(`${table.selector} > tbody > tr > :nth-child(${child})`)
		}
		for (let child = 1; child <= rightColumnCount; child ++) {
			selectors.push(`${table.selector} > tbody > tr > :nth-last-child(${child})`)
		}
		if (table.element.tFoot?.rows.length) {
			selectors.push(`${table.selector} > tfoot > tr > *`)
		}
		if (table.element.tHead?.rows.length) {
			selectors.push(`${table.selector} > thead > tr > *`)
		}

		if (!selectors.length) return
		this.rule = `
			${selectors.join(', ')} {
				box-shadow: 0 0 0 ${borderSpacing}px ${this.tableStyle.backgroundColor};
			}
		`
		table.styleSheet.push(this.rule)
	}

}
