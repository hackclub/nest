// Shared by the unified charts, so a group keeps its colour from one chart to the next
export const unifiedThemes = {
	recent: { light: 'var(--chart-2)', dark: 'var(--chart-1)' },
	stale: { light: 'var(--chart-5)', dark: 'var(--chart-2)' },
	none: { light: 'oklch(0.556 0 0)', dark: 'oklch(0.556 0 0)' },
	suspended: { light: 'var(--destructive)', dark: 'var(--destructive)' }
};
