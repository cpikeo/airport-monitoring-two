export type DashboardMapMode = '2d' | '3d'

export const TOWER_VIEW = { center: [99.16833, 25.05333] as [number, number], zoom: 15, pitch: 66, bearing: 103 }
export const SATELLITE_2D_VIEW = { center: TOWER_VIEW.center, zoom: 15.4, pitch: 0, bearing: TOWER_VIEW.bearing }

// CSS 绝对长度按 96 DPI 换算：2 cm ≈ 75.6 px。
const cmToPx = (cm: number) => Math.round(cm * 96 / 2.54)
const MAP_CENTER_SHIFT_PX = cmToPx(2)

export function runwayScreenOffset(mapHeight: number, viewMode: '2d' | '3d'): [number, number] {
  const runwayVerticalOffset = Math.round(mapHeight * (viewMode === '2d' ? 0.25 : 0.3))
  return [MAP_CENTER_SHIFT_PX, runwayVerticalOffset - MAP_CENTER_SHIFT_PX]
}

export function dashboardScreenOffset(mapHeight: number, viewMode: '2d' | '3d'): [number, number] {
  const [, offsetY] = runwayScreenOffset(mapHeight, viewMode)
  return viewMode === '2d' ? [-cmToPx(2.5), offsetY - cmToPx(8)] : [0, offsetY]
}
