import type { TargetKind } from '@/types'

// Shared silhouette for MapLibre markers and the dashboard's Vue icons.
export const flyingBirdPath = [
  'M1 33l10-2 7-6C10 21 5 14 3 3l10 8-3-7 12 10c4 3 6 7 7 10l4-5c2-4 7-4 10 0l5 2-6 2c-6 9-12 14-24 13l-12 8 2-6-7-5Z',
  'M29 19C32 12 37 8 42 5l-4 9c-3 0-6 3-8 7Z',
  'M37 20a1.3 1.3 0 1 0 2.6 0 1.3 1.3 0 1 0-2.6 0Z',
].join(' ')

export function alarmTypeSvg(type: TargetKind) {
  if (type === '鸟群') return `<svg viewBox="0 0 48 48" aria-hidden="true" class="flying-bird"><path d="${flyingBirdPath}" fill-rule="evenodd" fill="currentColor" stroke="none"/></svg>`
  if (type === '无人机') return '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M16 20h16v9H16zM16 22l-9-8m25 8 9-8M16 27l-9 8m25-8 9 8"/><circle cx="7" cy="13" r="5"/><circle cx="41" cy="13" r="5"/><circle cx="7" cy="36" r="5"/><circle cx="41" cy="36" r="5"/></svg>'
  if (type === '人员') return '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="9" r="5"/><path d="M16 44l8-16 8 16M11 18l13 5 13-5M24 23v7"/></svg>'
  return '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M8 32h32l-3-11-7-7H17l-6 7-3 11Zm4 0v6m24-6v6M14 25h20"/><circle cx="14" cy="35" r="4"/><circle cx="34" cy="35" r="4"/></svg>'
}
