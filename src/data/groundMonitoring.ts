import { controlledPerimeter, classifyAlarmZone } from './airportZones.ts'
import { vicinityPoint } from './airportVicinity.ts'
import { SATELLITE_2D_VIEW } from './airportMapView.ts'
import type { AlarmRecord } from '../types.ts'

export interface OutsideDetection {
  id: string
  type: '人员' | '车辆'
  coordinates: [number, number]
}

export function stationDetected(target: AlarmRecord) {
  return target.detection === 'station' || (!target.detection && !target.badgeNumber &&
    !target.terminalNumber && /5G-A.*基站/.test(target.source))
}

// 围界两侧及航站区外的被动探测。按沿跑道距离、横向距离（米）模拟短距离往返。
const paths: [OutsideDetection['type'], number, number][] = [
  ['车辆', -1220, 315], ['人员', -750, 275], ['人员', -390, 345], ['车辆', 60, 260],
  ['人员', 465, 330], ['车辆', 790, 286], ['人员', 1180, 245],
  ['人员', -1140, -350], ['车辆', -720, -375], ['人员', -340, -495],
  ['车辆', 140, -510], ['人员', 570, -475], ['车辆', 975, -320], ['人员', 1320, -295],
]
export function outsideDetections(at: number): OutsideDetection[] {
  return paths.flatMap(([type, x, y], index) => {
    const distance = type === '车辆' ? 95 : 24
    const coordinates = vicinityPoint(x + Math.sin(at / (17000 + index * 650) + index * 1.8) * distance, y)
    return classifyAlarmZone(coordinates) ? [] : [{ id: 'outer-' + index, type, coordinates }]
  })
}

// 在按地图方位旋转后的墨卡托平面拟合实际围界，避免经纬度外接矩形旋转后留白过大。
const bearing = SATELLITE_2D_VIEW.bearing * Math.PI / 180
const c = Math.cos(bearing), s = Math.sin(bearing)
const outline = controlledPerimeter.map(([lng, lat]) => {
  const x = lng / 360
  const y = -Math.asinh(Math.tan(lat * Math.PI / 180)) / (2 * Math.PI)
  return [x * c + y * s, y * c - x * s]
})
const [horizontal, vertical] = [0, 1].map(i => {
  const values = outline.map(p => p[i])
  const lo = Math.min(...values), hi = Math.max(...values)
  return { mid: (hi + lo) / 2, span: hi - lo }
})
export function groundOverview(width: number, height: number, left: number, right: number) {
  const center: [number, number] = [
    360 * (horizontal.mid * c - vertical.mid * s),
    -Math.atan(Math.sinh(2 * Math.PI * (vertical.mid * c + horizontal.mid * s))) * 180 / Math.PI,
  ]
  const available = Math.min(Math.max(1, width - left - right - 156) / horizontal.span,
    Math.max(1, height - 360) / vertical.span)
  const offset: [number, number] = [(left - right) / 2 - 12, -56]
  return { ...SATELLITE_2D_VIEW, center, offset, zoom: Math.min(SATELLITE_2D_VIEW.zoom, Math.log2(available / 512)) }
}
