import { describe, it, expect } from 'vitest'
import { comboBoxContainsFilter } from '../lib/utils'

describe('comboBoxContainsFilter', () => {
    const itemToString = (o: any) => o?.label || ''
    const primer = { value: 't.T3408', label: 'Primer Blub (t.T3408)' }
    const oring = { value: 't.T5120', label: 'O-Ring (t.T5120)' }

    it('keeps every item when input is empty or null', () => {
        expect(comboBoxContainsFilter({ item: primer, itemToString, inputValue: '' })).toBe(true)
        expect(comboBoxContainsFilter({ item: primer, itemToString, inputValue: null })).toBe(true)
    })

    it('narrows to items whose label contains the typed input (case-insensitive)', () => {
        // The reported bug: typing "T3408" must match "Primer Blub (t.T3408)"
        expect(comboBoxContainsFilter({ item: primer, itemToString, inputValue: 'T3408' })).toBe(true)
        expect(comboBoxContainsFilter({ item: primer, itemToString, inputValue: 't3408' })).toBe(true)
        // ...and must hide the unrelated O-Ring row
        expect(comboBoxContainsFilter({ item: oring, itemToString, inputValue: 'T3408' })).toBe(false)
    })

    it('falls back to String(item) when no itemToString is given', () => {
        expect(comboBoxContainsFilter({ item: 'T3408', inputValue: '340' })).toBe(true)
        expect(comboBoxContainsFilter({ item: 'T1176', inputValue: '340' })).toBe(false)
    })

    it('does not throw on a null/undefined item label', () => {
        expect(comboBoxContainsFilter({ item: null, itemToString, inputValue: 'x' })).toBe(false)
    })
})
