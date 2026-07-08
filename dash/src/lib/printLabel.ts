// Shared thermal-label printer for the shop-floor screens.
//
// The QA matrix (2026-07-02) flagged that Deflash Despatch (17), Despatch to U1
// (20), Final Visual (25) and Packing (28) all lacked a working Print option
// after a successful submission. Every one of those screens opens the same
// compact label pop-up, prints it, and auto-closes. Rather than duplicate the
// HTML + window.open dance in each component (like the older Material
// Processing / Master Batch Mixing screens do), consolidate it here.
//
// Kept intentionally minimal — no dependencies, no barcode image, plain
// monospace text so the label prints on any 58/80 mm thermal roll and any A4
// office printer alike. Existing screens with richer label templates
// (SubLotProcessEntry, MasterBatchMixingEntry, CompoundInspectionEntry, etc.)
// are NOT migrated to this helper; that would be scope creep.

export interface LabelLine {
    /** Small caption to the left, e.g. "Item" — leave empty for a plain value line. */
    label?: string
    /** The value to render on the right of the label. */
    value: string | number | null | undefined
}

export interface PrintLabelSpec {
    /** Small caption at the top of the label, e.g. "DEFLASH DISPATCH". */
    title: string
    /** The main barcode / large heading, printed in bold. */
    barcode: string
    /** Additional info lines shown under the barcode. */
    lines?: LabelLine[]
    /** Optional footer line above the timestamp, e.g. reference id. */
    footer?: string
}

const esc = (v: unknown) =>
    String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')

/**
 * Open a minimal print window with the given label content and trigger the
 * browser print dialog. The window auto-closes after a short delay so the
 * operator isn't left with orphan tabs.
 *
 * Returns false when the pop-up was blocked so the caller can surface an
 * inline error instead of failing silently.
 */
export function printLabel(spec: PrintLabelSpec): boolean {
    const w = window.open('', '_blank', 'width=380,height=280')
    if (!w) return false

    const ts = new Date().toISOString().replace('T', ' ').slice(0, 16)
    const lines = (spec.lines || [])
        .filter(l => l && l.value !== null && l.value !== undefined && String(l.value).trim() !== '')
        .map(l => l.label
            ? `<div class="row"><span class="k">${esc(l.label)}</span><span class="v">${esc(l.value)}</span></div>`
            : `<div class="m">${esc(l.value)}</div>`)
        .join('')

    w.document.write(`<html><head><title>${esc(spec.barcode)}</title>
        <style>
            body { font-family: monospace; padding: 12px; text-align: center; }
            .t { font-size: 11px; letter-spacing: 1px; opacity: 0.7; }
            .b { font-size: 24px; font-weight: 700; letter-spacing: 1px; margin: 8px 0; word-break: break-all; }
            .row { display: flex; justify-content: space-between; font-size: 12px; margin: 3px 0; }
            .k { color: #666; text-align: left; }
            .v { font-weight: 600; text-align: right; }
            .m { font-size: 12px; color: #444; margin: 3px 0; }
            .f { font-size: 10px; color: #888; margin-top: 10px; border-top: 1px dashed #ccc; padding-top: 6px; }
        </style>
    </head><body>
        <div class="t">${esc(spec.title)}</div>
        <div class="b">${esc(spec.barcode)}</div>
        ${lines}
        <div class="f">${esc(spec.footer || '')}${spec.footer ? '<br/>' : ''}${esc(ts)}</div>
        <script>window.onload = () => { window.print(); setTimeout(() => window.close(), 300); }</script>
    </body></html>`)
    w.document.close()
    return true
}
