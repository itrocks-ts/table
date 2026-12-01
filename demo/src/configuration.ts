
export type Language = 'javascript' | 'typescript'

type Plugin = { description: string; module: string; needs?: string[]; option?: string } & (
	{ initials: string; when: [string, string] } | { initials?: never; when?: never }
)

// Selecting a plugin enables its needs. Compatibility plugins follow their when condition.
export const catalog: Record<string, Plugin> = {
	TableEditFreezeHide: {
		description: 'Keep the editor behind frozen cells while scrolling.',
		initials: 'EF',
		module: 'edit-freeze/hide',
		when: ['TableEdit', 'TableFreeze']
	},
	TableEdit: {
		description: 'Click a cell to edit its contents.',
		module: 'edit',
		option: 'edit'
	},
	TableEditLock: {
		description: 'Keep inventory references read-only.',
		module: 'edit/lock',
		needs: ['TableEdit']
	},
	TableEditMove: {
		description: 'Move between cells with the arrow keys or Enter.',
		module: 'edit/move',
		needs: ['TableEdit']
	},
	TableFreeze: {
		description: 'Keep the header, reference and details in view.',
		module: 'freeze'
	},
	TableEditFreezeScroll: {
		description: 'Scroll the active cell out from under frozen cells.',
		initials: 'EF',
		module: 'edit-freeze/scroll',
		when: ['TableEdit', 'TableFreeze']
	},
	TableFreezeInheritBackground: {
		description: 'Hide scrolling content in the gaps between frozen cells.',
		module: 'freeze/inherit-background',
		needs: ['TableFreeze']
	},
	TableFreezeInheritBorder: {
		description: 'Keep borders visible on frozen cells with collapsed borders.',
		module: 'freeze/inherit-border',
		needs: ['TableFreeze']
	},
	TableColumnReorder: {
		description: 'Drag a column header to move its column.',
		module: 'column-reorder'
	},
	TableColumnReorderFreeze: {
		description: 'Keep frozen columns in place when reordering.',
		initials: 'RF',
		module: 'column-reorder-freeze',
		when: ['TableColumnReorder', 'TableFreeze']
	},
	TableColumnResize: {
		description: 'Drag a header edge to resize its column. Double-click to reset it.',
		module: 'column-resize',
		option: 'resize'
	},
	TableColumnAdd: {
		description: 'Use Add Location to insert a column.',
		module: 'column-add',
		needs: ['TableColumnReorder'],
		option: 'addition'
	},
	TableFeed: {
		description: 'Scroll to the bottom to load more items.',
		module: 'feed'
	},
	TableLink: {
		description: 'Click View to open an equipment record.',
		module: 'link',
		option: 'link'
	}
}

const initialization: Record<string, { after?: string[]; comment?: string }> = {
	TableColumnAdd: {
		after: [
			'TableColumnReorder',
			'TableColumnReorderFreeze',
			'TableFreeze',
			'TableFreezeInheritBackground',
			'TableFreezeInheritBorder'
		],
		comment: 'After TableColumnReorder and freeze plugins'
	},
	TableEdit: { after: ['TableEditFreezeHide'] },
	TableEditFreezeHide: { comment: 'Before TableEdit and TableFreeze' },
	TableFreeze: { after: ['TableEditFreezeHide'] },
	TableFreezeInheritBorder: {
		after: ['TableFreeze'],
		comment: 'After TableFreeze'
	}
}

export function activePlugins(explicit: ReadonlySet<string>)
{
	const active = new Set<string>()
	function include(name: string)
	{
		if (active.has(name) || catalog[name].when) return
		active.add(name)
		for (const dependency of catalog[name].needs ?? []) {
			include(dependency)
		}
	}
	for (const name of explicit) {
		include(name)
	}
	for (const [name, plugin] of Object.entries(catalog)) {
		if (plugin.when?.every(requirement => active.has(requirement))) {
			active.add(name)
		}
	}
	return new Set(Object.keys(catalog).filter(name => active.has(name)))
}

function alignEntries(separator: string, ...entries: [left: string, right: string][])
{
	const width = Math.max(...entries.map(([left]) => left.length))
	return entries.map(([left, right]) => left.padEnd(width) + separator + right)
}

export function configuration(active: ReadonlySet<string>, language: Language = 'javascript')
{
	const typed        = language === 'typescript'
	const query        = typed ? 'document.querySelector<HTMLTableElement>' : 'document.querySelector'
	const customFreeze = active.has('TableEditFreezeHide') || active.has('TableEditFreezeScroll')
	const table        = `${query}('#inventory')${typed ? '!' : ''}`
	const setup        = customFreeze
		? alignEntries(' = ', ['const table', table], ['const freeze', 'new TableFreeze()'])
		: [`const table = ${table}`]

	if (customFreeze) {
		setup.push('', 'freeze.closestScrollable = () => table')
	}
	if (active.has('TableFreezeInheritBorder')) {
		if (!customFreeze) {
			setup.push('')
		}
		setup.push("table.classList.add('collapsed')")
	}
	if (active.has('TableEdit')) {
		setup.push(
			'',
			'const edit = new TableEdit({',
			'\tcontrol: cell => (cell.closest(\'thead\') || cell.dataset.columnId === \'record\')',
			'\t\t? null',
			'\t\t: undefined',
			'})'
		)
	}
	if (active.has('TableColumnResize')) {
		setup.push(
			'',
			'const resize = new TableColumnResize({',
			...alignEntries(' ',
				['\tidentify:', 'header => header.dataset.columnId,'],
				['\tisResizable:', "header => header.dataset.columnId !== 'record'"]
			),
			'})'
		)
	}
	if (active.has('TableColumnAdd')) {
		setup.push('', 'const addition = new TableColumnAdd()')
	}
	if (active.has('TableLink')) {
		setup.push(
			'',
			'const link = new TableLink({',
			"\tcall: reference => table.dispatchEvent(new CustomEvent('equipment-open', { detail: reference }))",
			'})'
		)
	}
	if (active.size) {
		setup.push('', 'const editor = tableByElement(table, {', '\tplugins: [',
			...pluginLines(active, customFreeze), '\t]', '})')
	}
	else {
		setup.push('', 'const editor = tableByElement(table)')
	}
	if (active.has('TableColumnAdd')) {
		setup.push('',
			'async function addLocation()',
			'{',
			'\tconst source = {',
			"\t\tid: 'location',",
			'\t\tcreate() {',
			...alignEntries(' = ',
				['\t\t\tconst header', "document.createElement('th')"],
				['\t\t\theader.scope', "'col'"],
				['\t\t\theader.textContent', "'Location'"],
				['\t\t\tconst cells', 'Array.from(table.tBodies[0].rows, row => {']
			),
			...alignEntries(' = ',
				['\t\t\t\tconst cell', "document.createElement('td')"],
				['\t\t\t\tcell.dataset.columnId', "'location'"],
				['\t\t\t\tcell.textContent', "row.dataset.storage ?? ''"]
			),
			'\t\t\t\treturn cell',
			'\t\t\t})',
			'\t\t\treturn { header, cells }',
			'\t\t}',
			'\t}',
			'',
			'\tconst headers = Array.from(table.rows[0].cells)',
			'\tif (headers.some(header => header.dataset.columnId === source.id)) return addition.add(source)',
			'',
			...alignEntries(' = ',
				['\tconst details', "headers.find(header => header.dataset.columnId === 'record')"],
				['\tconst column', 'addition.begin(source)']
			),
			'\tif (details && (column.header.cellIndex > details.cellIndex)) column.moveTo(details.cellIndex)',
			'',
			'\tconst result = column.commit()',
			'\taddition.reveal(source.id)',
			'\treturn result',
			'}'
		)
	}
	const imports = [...active].map(name => [name, catalog[name].module])
	imports.push(['tableByElement', 'table'])
	imports.sort((a, b) => a[1].localeCompare(b[1]))
	const width = Math.max(...imports.map(([name]) => name.length))
	return {
		imports: imports.map(([name, module]) =>
			`import { ${name} }${' '.repeat(width - name.length + 1)}from '@itrocks/table/${module}.js'`).join('\n'),
		setup: setup.join('\n')
	}
}

function pluginLines(active: ReadonlySet<string>, customFreeze: boolean)
{
	const remaining = [...active].sort()
	const lines: string[] = []
	while (remaining.length) {
		const index = remaining.findIndex(name =>
			!initialization[name]?.after?.some(dependency => remaining.includes(dependency))
		)
		if (index < 0) {
			throw new Error('Circular plugin initialization order')
		}
		const [name]  = remaining.splice(index, 1)
		const value   = (customFreeze && (name === 'TableFreeze')) ? 'freeze' : (catalog[name].option ?? name)
		const comment = initialization[name]?.comment
		const suffix  = comment ? ` // ${comment}` : ''
		lines.push(`\t\t${value}${remaining.length ? ',' : ''}${suffix}`)
	}
	return lines
}
