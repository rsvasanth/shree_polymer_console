/**
 * @carbon/charts-react takes literal colour values in its `options.color.scale`
 * map, not CSS custom properties — the charting engine renders to SVG via D3,
 * outside the cascade that --cds-* tokens flow through. These are Carbon's own
 * published g100/white support-color and category hex values, not invented
 * colours, kept in one place so every chart references the same palette.
 */
export const CHART_COLORS = {
    success: '#24a148',
    error: '#da1e28',
    warning: '#f1c21b',
    info: '#4589ff',
    production: '#4589ff',
    quality: '#be95ff',
} as const
