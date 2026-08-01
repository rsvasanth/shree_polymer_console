export function flt(value: any, precision: number = 2): number {
    const num = parseFloat(value) || 0
    return Number(num.toFixed(precision))
}

/**
 * shouldFilterItem for @carbon/react <ComboBox>.
 *
 * Carbon's default in v1.111+ shows the full item list regardless of user input
 * (autoscrolling to the fuzzy match instead of narrowing). For our long item
 * dropdowns (~500 rows) this makes items with an exact match hard to find: e.g.
 * typing "t7006" scrolls to "Trial T7006" while the real "T7006" sits below the
 * viewport and looks missing. This helper narrows the dropdown to items whose
 * label (from itemToString) contains the typed input, case-insensitive.
 *
 * Pass to every ComboBox with a long list:
 *   <ComboBox ... shouldFilterItem={comboBoxContainsFilter} />
 */
export function comboBoxContainsFilter({
    item,
    itemToString,
    inputValue,
}: {
    item: any
    itemToString?: (item: any) => string
    inputValue: string | null
}): boolean {
    if (!inputValue) return true
    const label = itemToString ? itemToString(item) : String(item ?? '')
    return (label || '').toLowerCase().includes(inputValue.toLowerCase())
}
