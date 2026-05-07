import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function flt(value: any, precision: number = 2): number {
    const num = parseFloat(value) || 0
    return Number(num.toFixed(precision))
}
