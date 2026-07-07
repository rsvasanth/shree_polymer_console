export function flt(value: any, precision: number = 2): number {
    const num = parseFloat(value) || 0
    return Number(num.toFixed(precision))
}
