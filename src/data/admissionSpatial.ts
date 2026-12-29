import type { Severity } from '@/types'
import type { GeoJSONSourceSpecification } from 'maplibre-gl'
import { controlledPerimeter, isInsideZone, runwayRestrictedArea } from './airportZones'

export type AirportPoint = [number, number]
export type SpatialRule = {
  id: string
  name: string
  severity: Severity
  coordinates: AirportPoint[]
  note?: string
} & (
  | { kind: 'fence'; fenceId: string; fenceVersion: string }
  | { kind: 'polygon' }
  | { kind: 'route'; buffer: number; confirmSeconds: number }
)

export const spatialLabels = { fence: '已有禁区', polygon: '自定义禁区', route: '规定路径' }
export const triggerLabels = { unauthorized: '未授权进入管制区', fence: '已有禁区侵入', polygon: '自定义禁区侵入', route: '路径偏离', quality: '定位异常' }

export const airportFences: SpatialRule[] = [
  { id: 'perimeter', kind: 'fence', name: '机场围界区', fenceId: 'perimeter', fenceVersion: 'V1.0', severity: '一般', coordinates: controlledPerimeter },
  { id: 'runway', kind: 'fence', name: '跑道管制区', fenceId: 'runway', fenceVersion: 'V1.0', severity: '严重', coordinates: runwayRestrictedArea },
]

const metersPerDegree = 111320
const longitudeMeters = metersPerDegree * Math.cos(25.05 * Math.PI / 180)
const pairs = (points: readonly AirportPoint[]) => points.slice(1).map((point, index) => [points[index], point] as const)
const same = (a: AirportPoint, b: AirportPoint) => a[0] === b[0] && a[1] === b[1]
const distance = (a: AirportPoint, b: AirportPoint) => Math.hypot((a[0] - b[0]) * longitudeMeters, (a[1] - b[1]) * metersPerDegree)
export const routeLength = (points: readonly AirportPoint[]) => pairs(points).reduce((sum, [a, b]) => sum + distance(a, b), 0)
export const validLocation = ([lng, lat]: AirportPoint) =>
  Number.isFinite(lng) && lng >= -180 && lng <= 180 && Number.isFinite(lat) && lat >= -90 && lat <= 90

function segmentDistance(point: AirportPoint, a: AirportPoint, b: AirportPoint) {
  const x = (b[0] - a[0]) * longitudeMeters
  const y = (b[1] - a[1]) * metersPerDegree
  const dx = (point[0] - a[0]) * longitudeMeters
  const dy = (point[1] - a[1]) * metersPerDegree
  const lengthSquared = x * x + y * y
  const projection = lengthSquared ? Math.max(0, Math.min(1, (x * dx + y * dy) / lengthSquared)) : 0
  return Math.hypot(dx - projection * x, dy - projection * y)
}

function intersects(a: AirportPoint, b: AirportPoint, c: AirportPoint, d: AirportPoint) {
  if ([segmentDistance(a, c, d), segmentDistance(b, c, d), segmentDistance(c, a, b), segmentDistance(d, a, b)].some(value => value < 0.001)) return true
  const side = (p: AirportPoint, q: AirportPoint, r: AirportPoint) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]))
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
}

export function spatialRuleError(rule: SpatialRule) {
  const { coordinates, kind } = rule
  if (!rule.name.trim()) return '请输入空间规则名称。'
  if (rule.severity !== '一般' && rule.severity !== '严重') return '请选择有效的风险等级。'
  if (kind === 'fence') return airportFences.some(item => item.kind === 'fence' && item.fenceId === rule.fenceId) ? '' : '请选择有效的已有围栏。'
  if (coordinates.some(point => !validLocation(point) || point[0] < 99.10 || point[0] > 99.23 || point[1] < 25 || point[1] > 25.11)) {
    return '绘制顶点须位于机场监测地图范围内。'
  }
  const segments = pairs(coordinates)
  if (segments.some(([a, b]) => same(a, b))) return '相邻顶点不能重合。'
  if (kind === 'route') {
    if (coordinates.length < 2) return '规定路径至少需要两个顶点。'
    if (!Number.isFinite(rule.buffer) || rule.buffer <= 0 || !Number.isInteger(rule.confirmSeconds) || rule.confirmSeconds < 0) {
      return '允许偏离距离须为正数，确认时长须为非负整数。'
    }
    return ''
  }
  if (coordinates.length < 4 || !same(coordinates[0], coordinates[coordinates.length - 1])) return '自定义禁区至少需要三个顶点并闭合。'
  if (segments.some(([a, b], index) => segments.some(([c, d], other) => other > index + 1 &&
    !(index === 0 && other === segments.length - 1) && intersects(a, b, c, d)))) return '禁区边界不能自相交。'
  const origin = coordinates[0]
  const area = segments.reduce((sum, [a, b]) => sum + (a[0] - origin[0]) * (b[1] - origin[1]) - (b[0] - origin[0]) * (a[1] - origin[1]), 0)
  return Math.abs(area) * longitudeMeters * metersPerDegree < 0.01 ? '禁区必须具有有效面积。' : ''
}

export function spatialConflicts(rules: readonly SpatialRule[]) {
  const areas = rules.filter(rule => rule.kind !== 'route')
  return rules.flatMap(route => route.kind === 'route' ? areas.filter(area => route.coordinates.some(point => isInsideZone(point, area.coordinates)) ||
    pairs(route.coordinates).some(([a, b]) => pairs(area.coordinates).some(([c, d]) => intersects(a, b, c, d) ||
      Math.min(segmentDistance(a, c, d), segmentDistance(b, c, d), segmentDistance(c, a, b), segmentDistance(d, a, b)) <= route.buffer)))
    .map(area => route.name + '与' + area.name + '重叠') : [])
}

export interface SpatialViolation {
  kind: 'fence' | 'polygon' | 'route' | 'quality'
  rule?: SpatialRule
  distance?: number
  severity: Severity
}

export function evaluateSpatial(rules: readonly SpatialRule[], point: AirportPoint, quality: 'valid' | 'invalid'): SpatialViolation | undefined {
  if (!validLocation(point) || quality === 'invalid') return { kind: 'quality', severity: '一般' }
  const prohibited = rules.filter(rule => rule.kind !== 'route' && isInsideZone(point, rule.coordinates))
  const hit = prohibited.find(item => item.severity === '严重') ?? prohibited[0]
  if (hit && hit.kind !== 'route') return { kind: hit.kind, rule: hit, severity: hit.severity }
  const routes = rules.flatMap(rule => rule.kind === 'route'
    ? [{ rule, distance: Math.min(...pairs(rule.coordinates).map(([a, b]) => segmentDistance(point, a, b))) }] : [])
  if (!routes.length || routes.some(item => item.distance <= item.rule.buffer)) return
  const nearest = routes.reduce((best, item) => item.distance - item.rule.buffer < best.distance - best.rule.buffer ? item : best)
  return { kind: 'route', ...nearest, severity: nearest.rule.severity }
}

type GeoData = Exclude<GeoJSONSourceSpecification['data'], string | undefined>
type GeoFeature = Extract<GeoData, { type: 'Feature' }>

export function spatialFeatures(rules: readonly SpatialRule[]): Extract<GeoData, { type: 'FeatureCollection' }> {
  const features: GeoFeature[] = []
  for (const rule of rules) {
    if (rule.kind !== 'route') {
      features.push({ type: 'Feature', properties: { kind: rule.kind, name: rule.name }, geometry: { type: 'Polygon', coordinates: [rule.coordinates] } })
      continue
    }
    const corridor: AirportPoint[][][] = []
    for (const [a, b] of pairs(rule.coordinates)) {
      const angle = Math.atan2((b[1] - a[1]) * metersPerDegree, (b[0] - a[0]) * longitudeMeters)
      const ring: AirportPoint[] = []
      for (const [point, heading] of [[b, angle], [a, angle + Math.PI]] as const) {
        for (let index = 0; index <= 12; index++) {
          const direction = heading - Math.PI / 2 + index * Math.PI / 12
          ring.push([point[0] + Math.cos(direction) * rule.buffer / longitudeMeters, point[1] + Math.sin(direction) * rule.buffer / metersPerDegree])
        }
      }
      ring.push(ring[0])
      corridor.push([ring])
    }
    features.push({ type: 'Feature', properties: { kind: 'corridor' }, geometry: { type: 'MultiPolygon', coordinates: corridor } })
    features.push({ type: 'Feature', properties: { kind: 'route', name: rule.name }, geometry: { type: 'LineString', coordinates: rule.coordinates } })
  }
  return { type: 'FeatureCollection', features }
}
