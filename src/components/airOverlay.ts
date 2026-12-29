import type { Map as MapLibreMap } from 'maplibre-gl'
import { airportElevation, referenceHeight, vicinityModel, type VicinityId } from '../data/airportVicinity.ts'
import { flights, flightColors, flightSample } from '../data/airTraffic.ts'
import { alarmTypeSvg } from '../data/alarmMapIcons.ts'

type Projected = { along: number; across: number; lngLat: [number, number] }
type Anchor = Projected & { height: number }

// 复用三维分区的投影矩阵，使顶面标签与航迹在俯仰、旋转后仍落在对应高度。
export function createAirOverlay(map: MapLibreMap, project: (x: number, y: number) => Projected,
  zones: Record<VicinityId, boolean>, traffic: Record<keyof typeof flightColors, boolean>) {
  const container = map.getContainer()
  const root = document.createElement('div')
  root.className = 'air-overlay'
  const paths = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  paths.setAttribute('width', '100%')
  paths.setAttribute('height', '100%')
  root.append(paths)
  const labels = vicinityModel.flatMap(zone => {
    const [, inner, outer] = zone.sections.find(([x]) => x === 0)!
    return [-1, 1].map(side => {
      const el = document.createElement('div')
      el.className = 'air-zone-label'
      el.textContent = zone.id + ' 区'
      el.style.setProperty('--zone-color', zone.color)
      root.append(el)
      const point = { ...project(0, side * (inner + outer) / 2), height: Number(zone.height) }
      return { zone, point, el }
    })
  })
  const targets = flights.map(flight => {
    const el = document.createElement('div')
    el.className = 'air-flight'
    el.setAttribute('role', 'img')
    el.setAttribute('aria-label', flight.zone + ' 区' + flight.type + '模拟航迹，非告警')
    el.style.color = flightColors[flight.type]
    el.innerHTML = alarmTypeSvg(flight.type)
    root.append(el)
    const trail = document.createElementNS(paths.namespaceURI, 'polyline')
    trail.setAttribute('stroke', flightColors[flight.type])
    paths.append(trail)
    return { flight, el, trail, history: [] as Anchor[] }
  })
  container.append(root)
  let matrix: Float32Array | undefined
  let lastSample = -Infinity
  let terrainReady = false

  function elevation(point: Projected) {
    // 保山机场周边的 DEM 瓦片尚未就绪时 MapLibre 可能返回 0。
    return terrainReady ? map.queryTerrainElevation(point.lngLat) || null : null
  }
  function sample(flight: typeof flights[number], seconds: number): Anchor {
    const { x, y, height } = flightSample(flight, seconds)
    const point = project(x, y)
    return { ...point, height: height + (elevation(point) ?? airportElevation) - airportElevation }
  }
  function draw() {
    if (!matrix || document.hidden) return
    const m = matrix
    const w = container.clientWidth, h = container.clientHeight
    const seconds = performance.now() / 1000
    const refresh = seconds - lastSample >= 2
    root.classList.toggle('compact', map.getZoom() < 13)
    if (refresh) lastSample = seconds
    function screen({ along, across, height }: Anchor) {
      const clip = (i: number) => m[i] * along + m[i + 4] * across + m[i + 8] * height + m[i + 12]
      const depth = clip(3)
      if (depth <= 0) return
      return { x: w * (1 + clip(0) / depth) / 2, y: h * (1 - clip(1) / depth) / 2 }
    }
    function place(el: HTMLElement, point: ReturnType<typeof screen>, enabled: boolean) {
      el.hidden = !enabled || !point || point.x < 0 || point.x > w || point.y < 0 || point.y > h
      if (!el.hidden && point) el.style.transform = `translate3d(${point.x}px,${point.y}px,0) translate(-50%,-50%)`
    }
    for (const { zone, point, el } of labels) {
      if (refresh) point.height = referenceHeight(zone, elevation(point))
      place(el, screen(point), zones[zone.id])
    }
    for (const target of targets) {
      const { flight, el, trail } = target
      const enabled = traffic[flight.type]
      if (refresh || !target.history.length) {
        target.history = Array.from({ length: 20 }, (_, i) => sample(flight, seconds - (20 - i) * 3))
      }
      const head = screen(sample(flight, seconds))
      place(el, head, enabled)
      const points = enabled && head ? [...target.history.map(screen), head] : []
      trail.setAttribute('points', points.map(p => p ? p.x + ',' + p.y : '').join(' '))
    }
  }
  // 单独更新标注，不为模拟移动反复重绘卫星影像和 WebGL 地形。
  const timer = window.setInterval(draw, 100)
  return {
    render(m: Float32Array, ready: boolean, changed: boolean) {
      matrix = m
      terrainReady = ready
      if (changed) lastSample = -Infinity
      draw()
    },
    remove() {
      window.clearInterval(timer)
      root.remove()
    },
  }
}
