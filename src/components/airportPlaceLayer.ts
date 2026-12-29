import type { Map as AirportMap } from 'maplibre-gl'
import { airportPlaces } from '../data/airportPlaces'

export const placeLayerId = 'airport-places'

// 本地字体生成清晰的中英文图标，避免加载外部字形。由 MapLibre 做地形投影和碰撞避让。
function labelImage({ name, kind }: typeof airportPlaces[number]) {
  const compact = kind === 'taxi' || kind === 'stand'
  const size = kind === 'terminal' ? 14 : kind === 'stand' ? 11 : 12
  const font = `400 ${size}px "Microsoft YaHei", "PingFang SC", sans-serif`
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  ctx.font = font
  const lines = name.split(/(?=（[南北]紧急出口）)/)
  const width = Math.ceil(Math.max(...lines.map(line => ctx.measureText(line).width))) + (compact ? 10 : 8)
  const height = (size + 5) * lines.length + 2
  canvas.width = width * 2
  canvas.height = height * 2
  ctx.scale(2, 2)
  ctx.font = font
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'
  ctx.lineJoin = 'round'
  if (compact) {
    ctx.fillStyle = kind === 'taxi' ? '#161d26e8' : '#06263bd9'
    ctx.beginPath()
    ctx.roundRect(0, 0, width, height, 4)
    ctx.fill()
  } else {
    ctx.lineWidth = 2.5
    ctx.strokeStyle = '#021224ed'
  }
  ctx.fillStyle = kind === 'taxi' ? '#ffdb66' : kind === 'rescue' ? '#8affe0'
    : kind === 'end' || kind === 'terminal' ? '#abf4ff' : '#fff'
  lines.forEach((line, index) => {
    const y = (index + .5) * (size + 5) + 2
    if (!compact) ctx.strokeText(line, width / 2, y)
    ctx.fillText(line, width / 2, y)
  })
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}

export function addAirportPlaces(map: AirportMap) {
  if (map.getLayer(placeLayerId)) return
  const features = airportPlaces.map(place => {
    const icon = 'place-' + place.name
    if (!map.hasImage(icon)) map.addImage(icon, labelImage(place), { pixelRatio: 2 })
    return {
      type: 'Feature' as const,
      properties: { icon, priority: place.zoom, end: place.kind === 'end' },
      geometry: { type: 'Point' as const, coordinates: place.coordinates },
    }
  })
  map.addSource(placeLayerId, { type: 'geojson', data: { type: 'FeatureCollection', features } })
  map.addLayer({
    id: placeLayerId, type: 'symbol', source: placeLayerId,
    filter: ['>=', ['zoom'], ['floor', ['get', 'priority']]],
    layout: {
      'icon-image': ['get', 'icon'],
      'symbol-sort-key': ['get', 'priority'],
      'icon-offset': ['case', ['get', 'end'], ['literal', [0, -25]], ['literal', [0, 0]]],
      'icon-padding': 3,
      'icon-rotation-alignment': 'viewport',
      'icon-pitch-alignment': 'viewport',
    },
  })
}
