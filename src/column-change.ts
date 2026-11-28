
export function notifyColumnChange(table: HTMLTableElement, cells: readonly HTMLTableCellElement[])
{
	table.dispatchEvent(new CustomEvent('table-column-change', { detail: { cells } }))
}
