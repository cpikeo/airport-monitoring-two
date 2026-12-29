import { runwayRestrictedArea } from './airportZones.ts'

// 按用户提供的《机场邻近区域分级管控三维图（跑道两端填充版）》作图，仅供展示。
// 机场标高、跑道长度取自 MH/T 5092—2026。入口待用实测坐标替换。
export const airportElevation = 1665
const halfRunway = 2400 / 2
const radius = 3350
const aWidth = 1000
export const bWidth = 2000
// 与 MapLibre LngLat.distanceTo 的球面距离模型一致，单位为米。
const earthRadius = 6371008.8
const rad = Math.PI / 180
const transitionEnd = halfRunway + 1860
const aEnd = halfRunway + 2000
export const verticalScale = 2.5
export const vicinityZones = [
  { id: 'A', height: 75, color: '#ffb347' },
  { id: 'B', height: 120, color: '#32cabb' },
  { id: 'C', height: 150, color: '#63aaff' },
] as const
export type VicinityId = typeof vicinityZones[number]['id']
export type Section = [along: number, inner: number, outer: number]

// B、C 区原地面超过机场标高 +105、+120 m 时分别增加 15、30 m。
// 在线 DEM 仅近似原地面，天然遮蔽需要另行勘测，不能在此推定。
export function referenceHeight(zone: typeof vicinityZones[number], terrain: number | null) {
  if (zone.id === 'A' || terrain === null) return zone.height
  return Math.max(zone.height, terrain - airportElevation + (zone.id === 'B' ? 15 : 30))
}

// 利用现有禁区两条短边中点定轴，不把加宽、延长的禁区边界当作跑道入口。
function midpoint(a: number[], b: number[]): [number, number] {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
}
const [p0, p1, p2, p3] = runwayRestrictedArea
const south = midpoint(p0, p3)
const north = midpoint(p1, p2)
export const runwayCenter = midpoint(south, north)
export const runwayAngle = Math.atan2(
  (north[0] - south[0]) * Math.cos(runwayCenter[1] * rad),
  north[1] - south[1],
)

const sinLat = Math.sin(runwayCenter[1] * rad), cosLat = Math.cos(runwayCenter[1] * rad)
const sinAxis = Math.sin(runwayAngle), cosAxis = Math.cos(runwayAngle)

// 先沿中线大圆走 x 米，再从该点沿法向走 y 米。横向距离始终从中线量起。
export function vicinityPoint(x: number, y: number): [number, number] {
  const along = x / earthRadius, cross = y / earthRadius
  const up = Math.cos(along) * Math.cos(cross)
  const forward = Math.sin(along) * Math.cos(cross)
  const right = Math.sin(cross)
  const east = forward * sinAxis + right * cosAxis
  const northward = forward * cosAxis - right * sinAxis
  return [
    runwayCenter[0] + Math.atan2(east, up * cosLat - northward * sinLat) / rad,
    Math.asin(up * sinLat + northward * cosLat) / rad,
  ]
}

// 保留原过渡面外轮廓。两端封口，不再挖去起飞爬升面和进近面的楔形投影。
const transitionInner = 155 / 2 + 60 / 0.20
const transitionTip = 155 / 2 + 1800 * 0.10

// x 为沿跑道方向的距离，内、外边为距中线距离。相同 x 的两个截面代表封口处的直边。
export function zoneSections(id: VicinityId): Section[] {
  const half: Section[] = []
  if (id === 'A') {
    half.push([0, transitionInner, aWidth], [halfRunway + 60, transitionInner, aWidth],
      [transitionEnd, transitionTip, aWidth], [transitionEnd, 0, aWidth], [aEnd, 0, aWidth])
  } else if (id === 'B') {
    half.push([0, aWidth, bWidth], [aEnd, aWidth, bWidth], [aEnd, 0, bWidth])
  } else {
    half.push([0, bWidth, radius])
  }
  if (id !== 'A') {
    // 球面直角三角形的斜边为入口至弧线的距离，B/C 共用同一个分界角。
    const arc = radius / earthRadius
    const split = Math.acos(Math.sin(bWidth / earthRadius) / Math.sin(arc))
    const from = id === 'B' ? split : 0
    const to = id === 'B' ? Math.PI / 2 : split
    // 每段不超过 0.5°，弦中点与圆弧的距离小于 4 cm。
    const steps = Math.ceil((to - from) / (0.5 * rad))
    for (let i = 0; i <= steps; i++) {
      const angle = from + (to - from) * i / steps
      const x = halfRunway + earthRadius * Math.atan2(Math.sin(arc) * Math.sin(angle), Math.cos(arc))
      const inner = id === 'B' ? 0 : bWidth
      const y = earthRadius * Math.asin(Math.sin(arc) * Math.cos(angle))
      const outer = i === steps ? inner : i === 0 && id === 'B' ? bWidth : y
      half.push([x, inner, outer])
    }
  }
  return [...half.slice(1).reverse().map(([x, y, z]): Section => [-x, y, z]), ...half]
}

export const vicinityModel = vicinityZones.map(zone => ({ ...zone, sections: zoneSections(zone.id) }))

// 透视投影下，靠近观察者的一侧更大。以跑道中点为固定锚点，逐顶点反算可用缩放。
export function vicinityCamera(width: number, height: number, sideInset: number, fov: number, offsetY: number) {
  const pitch = 50
  const tilt = pitch * Math.PI / 180
  const bearing = 102
  const angle = runwayAngle - bearing * Math.PI / 180
  const focal = height / (2 * Math.tan(fov * Math.PI / 360))
  const cy = offsetY / (Math.cos(tilt) + offsetY * Math.sin(tilt) / focal)
  const horizontal = Math.max(100, width / 2 - sideInset - 74)
  const vertical = Math.max(100, height / 2 - 110)
  let scale = Infinity
  for (const zone of vicinityModel) {
    for (const [x, inner, outer] of zone.sections) {
      for (const y of [-outer, -inner, inner, outer]) {
        const right = Math.abs(x * Math.sin(angle) + y * Math.cos(angle))
        const down = -x * Math.cos(angle) + y * Math.sin(angle)
        for (const z of [0, zone.height * verticalScale]) {
          const depth = down * Math.sin(tilt) + z * Math.cos(tilt)
          const dy = down * Math.cos(tilt) - z * Math.sin(tilt)
          const distance = 1 - cy * Math.sin(tilt) / focal
          const centerY = cy * Math.cos(tilt)
          const dxLimit = right + horizontal * depth / focal
          const bottomLimit = dy + vertical * depth / focal
          const topLimit = -dy + vertical * depth / focal
          if (dxLimit > 0) scale = Math.min(scale, horizontal * distance / dxLimit)
          if (bottomLimit > 0) scale = Math.min(scale, (vertical * distance - centerY) / bottomLimit)
          if (topLimit > 0) scale = Math.min(scale, (vertical * distance + centerY) / topLimit)
        }
      }
    }
  }
  const circumference = 2 * Math.PI * earthRadius * cosLat
  const zoom = Math.log2(scale * circumference / 512)
  return { center: runwayCenter, bearing, pitch, zoom, offset: [0, offsetY] as [number, number] }
}
