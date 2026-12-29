<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, toRef, watch } from 'vue'
import * as maplibregl from 'maplibre-gl'
import type { GeoJSONSource, GeoJSONSourceSpecification, Map as MapLibreMap, MapMouseEvent, MapGeoJSONFeature, StyleSpecification } from 'maplibre-gl'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { Car, ChevronDown, ChevronUp, Layers3, MapPin, Minus, Navigation, PersonStanding, Plus, Rotate3D, RotateCcw, RotateCw, X } from 'lucide-vue-next'
import BirdIcon from './common/BirdIcon.vue'
import { dashboardScreenOffset, SATELLITE_2D_VIEW, TOWER_VIEW, type DashboardMapMode } from '@/data/airportMapView'
import { groundOverview, stationDetected, type OutsideDetection } from '@/data/groundMonitoring'
import { runwayAngle, vicinityCamera, vicinityZones } from '@/data/airportVicinity'
import { runwayCodePoints } from '@/data/airportPlaces'
import { addAirportPlaces, placeLayerId } from './airportPlaceLayer'
import { airBuffer, isAerial } from '@/data/alarmLocation'
import { flightColors } from '@/data/airTraffic'
import DroneIcon from './common/DroneIcon.vue'
import { createVicinityLayer } from './vicinityLayer'
import { controlledPerimeter, runwayRestrictedArea } from '@/data/airportZones'
import { streetRasterSource } from '@/data/mapBaseSources'
import {board as runwayBoard} from '@/runway/client'
import { dashboardImagery, imageryProtocol, loadDashboardTile } from '@/data/dashboardImagery'
import type { AlarmAction, AlarmAuthorizationOptions, AlarmRecord, AuthorizedTarget, LayerState, TargetKind } from '@/types'
import { admissionMapLayers } from '@/data/admissionMapLayers'
import { spatialFeatures, spatialLabels, triggerLabels } from '@/data/admissionSpatial'
import { versionLabel } from '@/services/admissionPlans'
import { alarmTypeSvg } from '@/data/alarmMapIcons'
import AlarmActions from './AlarmActions.vue'
import TrackingCamera from './TrackingCamera.vue'

maplibregl.setWorkerUrl(maplibreWorkerUrl)

const props = defineProps<{
  mode: DashboardMapMode
  pixelRatio: number
  outsideTargets: OutsideDetection[]
  alarms: AlarmRecord[]; authorizedTargets: AuthorizedTarget[]; selected?: AlarmRecord
  authorizationOptions?: AlarmAuthorizationOptions; canReviewAlarms: boolean; canRevokeAuthorization: (target: AuthorizedTarget) => boolean
}>()
const emit = defineEmits<{
  runway: [device:string]
  select: [alarm: AlarmRecord]; closeFocus: []; mapReady: []; alarmAction: [action: AlarmAction]; revokeAuthorization: [id: string, permitId: string]
}>()

const mapContainer = ref<HTMLDivElement>()
const alarmFocusWindow = ref<HTMLElement>()
const cameraDock = ref<HTMLElement>()
const cameraVisible = ref(true)
const pinned = ref<{ id: string; authorized: boolean }>()
const mapReady = ref(false)
const mapError = ref('')
const mode = toRef(props, 'mode')
const selectedAuthorizedId = ref<string>()
const selectedAdmissionId = ref('')
const selectedAuthorized = computed(() => props.selected ? undefined : props.authorizedTargets.find(target => target.id === selectedAuthorizedId.value))
const focusedTarget = computed(() => props.selected ?? selectedAuthorized.value)
// Camera tracking is independent of map focus and layer visibility.
const latestAlarm = computed(() => props.alarms.reduce<AlarmRecord | undefined>((latest, alarm) => {
  if (alarm.status !== '未处置') return latest
  return !latest || (alarm.date ?? '') + alarm.time > (latest.date ?? '') + latest.time ? alarm : latest
}, undefined))
const pinnedTarget = computed(() => {
  const pin = pinned.value
  if (!pin) return
  if (pin.authorized) return props.authorizedTargets.find(target => target.id === pin.id)
  return props.alarms.find(alarm => alarm.id === pin.id && alarm.status === '未处置')
    ?? (props.selected?.id === pin.id && props.selected.status === '未处置' ? props.selected : undefined)
})
watch(pinnedTarget, target => { if (!target) pinned.value = undefined })
const trackingFocus = computed(() => Boolean(cameraVisible.value && pinnedTarget.value &&
  pinnedTarget.value.id === focusedTarget.value?.id && pinned.value?.authorized === !!selectedAuthorized.value))
function toggleTracking() {
  const target = focusedTarget.value
  if (!target) return
  pinned.value = trackingFocus.value ? undefined : { id: target.id, authorized: !('status' in target) }
  cameraVisible.value = true
}
const runwayDevice = computed(()=>{
  const target=focusedTarget.value, job=runwayBoard.value?.lock
  if(!job||!target)return
  const device=target.type==='人员'?target.badgeNumber:target.type==='车辆'?target.terminalNumber:undefined
  if(device&&runwayBoard.value?.boundDevices?.includes(target.type+':'+device))return device
})
const selectedAdmission = computed(() => {
  const admissions = selectedAuthorized.value?.admissions
  return admissions?.find(item => item.id === selectedAdmissionId.value) ?? admissions?.[0]
})
const focusSpatial = computed(() => props.selected?.ruleContext?.rules ?? selectedAdmission.value?.rules ?? [])
const spatialLayerIds = admissionMapLayers('target-plan')
const showSpatial = ref(true)
const authorizedDetails = computed(() => {
  const target = selectedAuthorized.value
  if (!target) return []
  const identity: [string, string | null | undefined][] = target.type === '人员'
    ? [['姓名', target.name], ['工牌编号', target.badgeNumber], ['人员编号', target.employeeId], ['岗位', target.position]]
    : [
      ['车辆呼号', target.callSign],
      ['车辆定位终端编号', target.terminalNumber], ['车辆类型', target.vehicleType],
    ]
  return [...identity, ['所属部门', target.department] as const, ...(target.type === '人员' ? [['联系电话', target.phone] as const] : [])]
})
const MAX_MAP_PITCH = 90
const MAX_AZIMUTH = 360
const PITCH_STEP = 5
const BEARING_STEP = 15
const pitchTicks = [0, 15, 30, 45, 60, 75, 90]
const azimuthTicks = [0, 45, 90, 135, 180, 225, 270, 315, 360]
const currentBearing = ref(TOWER_VIEW.bearing)
const currentPitch = ref(TOWER_VIEW.pitch)
const azimuthAtFullTurn = ref(false)
const cameraAzimuth = computed(() => {
  const azimuth = (currentBearing.value + MAX_AZIMUTH) % MAX_AZIMUTH
  return azimuth === 0 && azimuthAtFullTurn.value ? MAX_AZIMUTH : azimuth
})
const showCameraControls = ref(false)
const cameraControlToggle = ref<HTMLButtonElement>()
const showLayers = ref(true)
const vicinityVisible = reactive({ A: true, B: true, C: true })
const trafficVisible = reactive({ 无人机: true, 鸟群: true })
const overviewScale = ref(true)
const isVicinityView = computed(() => mode.value === '3d' && !focusedTarget.value)
const layers = reactive<LayerState>({ zone: true, buffer: true, runway: true })
const showOutside = ref(true)
const showStation = ref(true)
const showDevice = ref(true)
const outsideMarkers = new Map<string, maplibregl.Marker>()
const runwayCodeMarkers: maplibregl.Marker[] = []
const showPlaces = ref(true)
watch(showPlaces, visible => {
  if (map?.getLayer(placeLayerId)) map.setLayoutProperty(placeLayerId, 'visibility', visible ? 'visible' : 'none')
})
const report = computed(() => runwayBoard.value?.runwayReport)
const alarmLayers = reactive<Record<TargetKind, boolean>>({ 无人机: true, 鸟群: true, 车辆: true, 人员: true })
const authorizedLayers = reactive<Record<AuthorizedTarget['type'], boolean>>({ 车辆: true, 人员: true })
const allAlarmOptions = [
  { type: '无人机', icon: DroneIcon, colorClass: 'legend-drone-icon' },
  { type: '鸟群', icon: BirdIcon, colorClass: 'legend-bird' },
  { type: '车辆', icon: Car, colorClass: 'legend-car-icon' },
  { type: '人员', icon: PersonStanding, colorClass: 'person-alarm-icon' },
] as const
const alarmLayerOptions = computed(() => allAlarmOptions.filter(item => isAerial(item.type) === (mode.value === '3d')))
const authorizedLayerOptions = computed(() => mode.value === '3d' ? [] : [
  { type: '车辆', icon: Car },
  { type: '人员', icon: PersonStanding },
] as const)
const trafficOptions = [{ type: '无人机', icon: DroneIcon }, { type: '鸟群', icon: BirdIcon }] as const
const aerialAlarmTypes = ['无人机', '鸟群'] as const
const aerialAlarmLayerIds = ['aerial-alarm-extrusion', 'aerial-alarm-base'] as const
const displayedAlarms = computed(() => props.selected ? [props.selected] : selectedAuthorized.value ? [] : props.alarms)
const displayedAuthorized = computed(() => {
  if (props.selected) return []
  const targets = selectedAuthorized.value ? [selectedAuthorized.value] : props.authorizedTargets
  return targets.filter(target => authorizedLayers[target.type])
})
const focusedPositionLabel = computed(() => {
  if (!props.selected || props.alarms.some(alarm => alarm.id === props.selected?.id)) return ''
  return props.selected.status === '未处置' ? '最后告警位置' : '历史记录'
})
const focusedAlarmTime = computed(() => {
  const alarm = props.selected
  if (!alarm) return ''
  const match = /^A\d{4}(\d{2})(\d{2})/.exec(alarm.id)
  const monthDay = alarm.date?.slice(5) || (match ? `${match[1]}-${match[2]}` : '')
  return monthDay ? `${monthDay} ${alarm.time}` : alarm.time
})
let map: MapLibreMap | undefined
let trajectoryStartMarker: maplibregl.Marker | undefined
const twoDAlarmMarkers = new Map<string, maplibregl.Marker>()
const threeDAlarmMarkers = new Map<string, maplibregl.Marker>()
const authorizedMarkers = new Map<string, maplibregl.Marker>()

const fallbackRasterStyle: StyleSpecification = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    'osm-raster': streetRasterSource,
  },
  layers: [{ id: 'osm-raster', type: 'raster', source: 'osm-raster' }],
}

function collectNumericFilterFields(expression: unknown, fields: Set<string>) {
  if (!Array.isArray(expression)) return
  const operator = expression[0]
  if (operator === '<' || operator === '<=' || operator === '>' || operator === '>=') {
    expression.slice(1).forEach((operand) => {
      if (Array.isArray(operand) && operand[0] === 'get' && typeof operand[1] === 'string') fields.add(operand[1])
    })
  }
  expression.forEach(item => collectNumericFilterFields(item, fields))
}

function sanitizeStyleFilters(style: StyleSpecification) {
  const useOpenFreeMapFonts = typeof style.glyphs === 'string' && style.glyphs.includes('tiles.openfreemap.org/fonts')
  style.layers.forEach((layer) => {
    if (useOpenFreeMapFonts && layer.type === 'symbol') {
      layer.layout = { ...layer.layout, 'text-font': ['Noto Sans Regular'] }
      const sourceLayer = layer['source-layer']
      const hideBaseMapLabel = layer.id.toLowerCase().includes('shield')
        || sourceLayer === 'aerodrome_label'
        || sourceLayer === 'poi'
      if (hideBaseMapLabel) layer.layout = { ...layer.layout, visibility: 'none' }
    }
    if (!('filter' in layer)) return
    const filter = layer.filter
    if (!filter) return
    const numericFields = new Set<string>()
    collectNumericFilterFields(filter, numericFields)
    if (!numericFields.size) return
    const guards = [...numericFields].map(field => ['==', ['typeof', ['get', field]], 'number'])
    layer.filter = ['all', ...guards, filter] as unknown as typeof filter
  })
  return style
}

async function loadSafeBaseStyle(): Promise<StyleSpecification> {
  const styleUrl = import.meta.env.VITE_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/liberty'
  try {
    const response = await fetch(styleUrl)
    if (!response.ok) throw new Error(`地图样式请求失败：HTTP ${response.status}`)
    return sanitizeStyleFilters(await response.json() as StyleSpecification)
  } catch (error) {
    console.warn('矢量底图样式加载失败，已切换到安全栅格底图。', error)
    return structuredClone(fallbackRasterStyle)
  }
}

type GeoJsonData = NonNullable<GeoJSONSourceSpecification['data']>
const featureCollection = (features: Array<Record<string, unknown>>) => ({ type: 'FeatureCollection' as const, features } as unknown as GeoJsonData)

function createAerialAlarmFootprint(center: [number, number], radiusMeters: number) {
  const [longitude, latitude] = center
  const latitudeScale = radiusMeters / 111_320
  const longitudeScale = radiusMeters / (111_320 * Math.cos(latitude * Math.PI / 180))
  const coordinates: [number, number][] = []
  for (let index = 0; index <= 12; index += 1) {
    const angle = (index / 12) * Math.PI * 2
    coordinates.push([
      longitude + Math.cos(angle) * longitudeScale,
      latitude + Math.sin(angle) * latitudeScale,
    ])
  }
  return coordinates
}

function escapeHtml(value: string | number) {
  return String(value).replace(/[&<>'"]/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;',
  })[character] || character)
}

function selectMapAlarm(id: string | undefined) {
  const alarm = displayedAlarms.value.find(item => item.id === id)
  if (alarm && (props.selected || alarmLayers[alarm.type])) emit('select', alarm)
}

function createTwoDAlarmMarker(alarm: AlarmRecord) {
  if (!map || twoDAlarmMarkers.has(alarm.id)) return

  const markerElement = document.createElement('div')
  markerElement.className = 'alarm-2d-marker'
  if (alarm.type === '鸟群' || alarm.type === '无人机') markerElement.classList.add('is-aerial')
  markerElement.dataset.detection = stationDetected(alarm) ? 'station' : 'device'
  markerElement.dataset.alarmId = alarm.id
  markerElement.dataset.severity = alarm.severity
  markerElement.classList.toggle('is-person-alarm', alarm.type === '人员')
  markerElement.hidden = mode.value !== '2d' || !alarmLayers[alarm.type]

  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'alarm-2d-target'
  button.setAttribute('aria-label', `选中${alarm.severity}告警，${alarm.summary}`)
  button.innerHTML = `
    <span class="alarm-2d-halo" aria-hidden="true"><i></i><i></i><i></i></span>
    <span class="alarm-2d-reticle" aria-hidden="true">
      ${alarmTypeSvg(alarm.type)}<i></i><i></i><i></i><i></i>
      ${stationDetected(alarm) ? '<b class="station-signal"></b>' : ''}
    </span>
  `
  button.addEventListener('click', (event) => {
    event.stopPropagation()
    selectMapAlarm(alarm.id)
  })
  markerElement.append(button)

  const marker = new maplibregl.Marker({ element: markerElement, anchor: 'center' })
    .setLngLat(alarm.coordinates)
    .addTo(map)
  twoDAlarmMarkers.set(alarm.id, marker)
}

function syncOutsideTargets() {
  if (!map || !mapReady.value) return
  const targets = mode.value === '2d' && showOutside.value && !focusedTarget.value ? props.outsideTargets : []
  const ids = new Set(targets.map(target => target.id))
  for (const [id, marker] of outsideMarkers) {
    if (ids.has(id)) continue
    marker.remove()
    outsideMarkers.delete(id)
  }
  for (const target of targets) {
    const existing = outsideMarkers.get(target.id)
    if (existing) {
      existing.setLngLat(target.coordinates)
      continue
    }
    const element = document.createElement('div')
    element.className = 'outer-detection'
    element.setAttribute('role', 'img')
    element.setAttribute('aria-label', '5G-A 基站探测 · 围界外' + target.type)
    element.innerHTML = alarmTypeSvg(target.type)
    outsideMarkers.set(target.id, new maplibregl.Marker({ element }).setLngLat(target.coordinates).addTo(map))
  }
}

// 字符基线沿跑道中线，视角转到另一侧时翻转文字以保持正读。
const runwayTextBearing = runwayAngle * 180 / Math.PI + 90
const runwayTextRotation = computed(() =>
  Math.cos((runwayTextBearing - currentBearing.value) * Math.PI / 180) < 0
    ? runwayTextBearing - 180 : runwayTextBearing
)
watch(runwayTextRotation, angle => runwayCodeMarkers.forEach(marker => marker.setRotation(angle)))

function clearRunwayCodes() {
  runwayCodeMarkers.splice(0).forEach(marker => marker.remove())
}

// 目标移动或收展侧栏时，只挪动可能挡住代码的文字，定位点仍在原坐标上。
function placeAuthorizedCaptions() {
  const view = map
  if (!view || !authorizedMarkers.size) return
  const codes = runwayCodeMarkers.map(marker => view.project(marker.getLngLat()))
  for (const marker of authorizedMarkers.values()) {
    const pin = view.project(marker.getLngLat())
    const overlap = codes.some(({ x, y }) =>
      x > pin.x - 10 && x < pin.x + 150 && y > pin.y - 48 && y < pin.y + 16)
    marker.getElement().classList.toggle('caption-above', overlap)
  }
}

function syncRunwayCode() {
  if (!map || !mapReady.value) return
  if (!report.value || !layers.runway || focusedTarget.value) {
    clearRunwayCodes()
    placeAuthorizedCaptions()
    return
  }
  if (!runwayCodeMarkers.length) {
    for (const point of runwayCodePoints) {
      const element = document.createElement('div')
      element.className = 'runway-condition'
      runwayCodeMarkers.push(new maplibregl.Marker({
        element, anchor: 'center', rotationAlignment: 'map', pitchAlignment: 'map',
        rotation: runwayTextRotation.value, subpixelPositioning: true,
      }).setLngLat(point).addTo(map))
    }
  }
  for (const marker of runwayCodeMarkers) {
    const element = marker.getElement()
    element.textContent = report.value.code
    element.title = '跑道状况 ' + report.value.code + ' · 场务报送时间 ' + report.value.at.replace('T', ' ')
    element.setAttribute('aria-label', element.title)
  }
  placeAuthorizedCaptions()
}

watch([mapReady, mode, showOutside, () => props.outsideTargets, focusedTarget], syncOutsideTargets)
watch([mapReady, mode, report, () => layers.runway, focusedTarget], syncRunwayCode)

function updateTwoDMarkerSelection(selectedId?: string) {
  twoDAlarmMarkers.forEach((marker, id) => {
    marker.getElement().querySelector('button')?.setAttribute('aria-pressed', String(id === selectedId))
  })
}

function createThreeDAlarmMarker(alarm: AlarmRecord) {
  if (!map || threeDAlarmMarkers.has(alarm.id)) return
  const aerial = alarm.type === '鸟群' || alarm.type === '无人机'
  const markerElement = document.createElement('div')
  markerElement.className = `alarm-3d-marker ${aerial ? 'is-aerial' : 'is-ground'}`
  markerElement.dataset.alarmId = alarm.id
  markerElement.dataset.severity = alarm.severity
  markerElement.classList.toggle('is-person-alarm', alarm.type === '人员')
  markerElement.style.display = mode.value === '3d' && alarmLayers[alarm.type] ? '' : 'none'
  markerElement.innerHTML = `
    <div class="alarm-3d-scene" role="button" tabindex="0" aria-label="选中${escapeHtml(alarm.severity)}告警，${escapeHtml(alarm.summary)}">
      ${aerial ? `
        <div class="alarm-3d-cylinder">
          <i class="cylinder-ring ring-one"></i><i class="cylinder-ring ring-two"></i><i class="cylinder-ring ring-three"></i>
          <span class="alarm-3d-beam"></span>
          <div class="alarm-3d-reticle">${alarmTypeSvg(alarm.type)}<i></i><i></i><i></i><i></i></div>
        </div>` : `
        <div class="alarm-3d-ground-target">
          <div class="alarm-3d-reticle">${alarmTypeSvg(alarm.type)}<i></i><i></i><i></i><i></i></div>
        </div>`}
      <div class="alarm-3d-base"><i></i><i></i><i></i></div>
    </div>
  `

  const selectAlarm = (event: Event) => {
    event.stopPropagation()
    selectMapAlarm(alarm.id)
  }
  markerElement.addEventListener('click', selectAlarm)
  markerElement.querySelector('.alarm-3d-scene')?.addEventListener('keydown', (event) => {
    if (event instanceof KeyboardEvent && (event.key === 'Enter' || event.key === ' ')) selectAlarm(event)
  })
  const marker = new maplibregl.Marker({ element: markerElement, anchor: 'center' })
    .setLngLat(alarm.coordinates)
    .addTo(map)
  threeDAlarmMarkers.set(alarm.id, marker)
}

function updateThreeDMarkerSelection(selectedId?: string) {
  threeDAlarmMarkers.forEach((marker, id) => marker.getElement().classList.toggle('is-selected', id === selectedId))
}

function addSource(id: string, data: GeoJsonData) {
  if (!map || map.getSource(id)) return
  map.addSource(id, { type: 'geojson', data })
}

function authorizedCaption(target: AuthorizedTarget) {
  if (target.type === '人员') return [target.badgeNumber?.trim() || '工牌编号待录入', target.name?.trim() || '姓名待录入'] as const

  return [target.callSign?.trim() || '呼号待录入', target.terminalNumber || ''] as const
}

function syncAuthorizedMarkers(targets: AuthorizedTarget[]) {
  if (!map) return
  const activeIds = new Set(targets.map(target => target.id))
  for (const [id, marker] of authorizedMarkers) {
    if (activeIds.has(id)) continue
    marker.remove()
    authorizedMarkers.delete(id)
  }
  for (const target of targets) {
    let marker = authorizedMarkers.get(target.id)
    if (!marker) {
      const element = document.createElement('button')
      element.type = 'button'
      element.className = 'authorized-target-marker'
      element.dataset.kind = target.type
      element.addEventListener('click', (event) => {
        event.stopPropagation()
        selectedAuthorizedId.value = target.id
      })
      element.innerHTML = `
        <span class="authorized-pin" aria-hidden="true">${alarmTypeSvg(target.type)}</span>
        <span class="authorized-caption" aria-hidden="true"><b></b><small></small></span>`
      marker = new maplibregl.Marker({ element, anchor: 'bottom' })
      marker.setLngLat(target.coordinates).addTo(map)
      authorizedMarkers.set(target.id, marker)
    } else marker.setLngLat(target.coordinates)
    const [number, name] = authorizedCaption(target)
    const element = marker.getElement()
    element.setAttribute('aria-label', `授权${target.type} ${number} ${name}`)
    element.querySelector('.authorized-caption b')!.textContent = number
    element.querySelector('.authorized-caption small')!.textContent = name
  }
  placeAuthorizedCaptions()
}

function addTrajectoryArrowImage() {
  if (!map || map.hasImage('trajectory-arrow')) return
  const canvas = document.createElement('canvas')
  canvas.width = 32
  canvas.height = 32
  const context = canvas.getContext('2d')
  if (!context) return
  context.beginPath()
  context.moveTo(9, 6)
  context.lineTo(25, 16)
  context.lineTo(9, 26)
  context.lineTo(13, 16)
  context.closePath()
  context.lineJoin = 'round'
  context.lineWidth = 3
  context.strokeStyle = '#052743'
  context.fillStyle = '#d0fbff'
  context.stroke()
  context.fill()
  map.addImage('trajectory-arrow', context.getImageData(0, 0, 32, 32), { pixelRatio: 2 })
}

function aerialAlarmData(alarms: AlarmRecord[]) {
  return featureCollection(alarms
    .filter(item => item.type === '鸟群' || item.type === '无人机')
    .map(item => ({
      type: 'Feature',
      properties: {
        id: item.id,
        type: item.type,
        severity: item.severity,
        height: item.type === '无人机' ? 77.5 : 52.5,
      },
      geometry: {
        type: 'Polygon',
        coordinates: [createAerialAlarmFootprint(item.coordinates, item.type === '无人机' ? 1.6 : 1.3)],
      },
    })))
}

function syncAlarmMarkers(alarms: AlarmRecord[]) {
  const activeIds = new Set(alarms.map(alarm => alarm.id))
  for (const markers of [twoDAlarmMarkers, threeDAlarmMarkers]) {
    for (const [id, marker] of markers) {
      if (activeIds.has(id)) continue
      marker.remove()
      markers.delete(id)
    }
  }

  for (const alarm of alarms) {
    createTwoDAlarmMarker(alarm)
    createThreeDAlarmMarker(alarm)
    const source = isAerial(alarm.type) ? '' : stationDetected(alarm) ? '5G-A基站' : alarm.type === '人员' ? '定位工牌' : '车载终端'
    const label = `选中${source}${alarm.severity}告警，${alarm.summary}`
    for (const marker of [twoDAlarmMarkers.get(alarm.id), threeDAlarmMarkers.get(alarm.id)]) {
      if (!marker) continue
      marker.setLngLat(alarm.coordinates)
      const element = marker.getElement()
      element.dataset.severity = alarm.severity
      element.querySelector('button, [role="button"]')?.setAttribute('aria-label', label)
    }
  }
  updateTwoDMarkerSelection(props.selected?.id)
  updateThreeDMarkerSelection(props.selected?.id)
}

function updateAlarmPositions(alarms: AlarmRecord[]) {
  if (!map || !mapReady.value) return
  syncAlarmMarkers(alarms)
  applyAlarmDimensionMode(mode.value)
  const aerialSource = map.getSource<GeoJSONSource>('aerial-alarm-volumes')
  if (aerialSource) {
    void aerialSource.setData(aerialAlarmData(alarms)).catch((error) => {
      if (map) console.warn('空中告警位置更新失败', error)
    })
  }
}

function airportZones() {
  return featureCollection([
    { type: 'Feature', properties: { kind: 'restricted-zone', name: '围界区' }, geometry: { type: 'Polygon', coordinates: [controlledPerimeter] } },
    { type: 'Feature', properties: { kind: 'air-buffer', name: '缓冲区' }, geometry: { type: 'Polygon', coordinates: [airBuffer, runwayRestrictedArea] } },
    { type: 'Feature', properties: { kind: 'runway-restricted-zone', name: '跑道禁区', category: '禁止侵入' }, geometry: { type: 'Polygon', coordinates: [runwayRestrictedArea] } },
  ])
}

function addBusinessLayers() {
  if (!map) return
  addSource('airport-zones', airportZones())
  addSource('aerial-alarm-volumes', aerialAlarmData(displayedAlarms.value))
  addSource('focused-alarm-trajectory', featureCollection([]))
  addSource('target-plan', spatialFeatures(focusSpatial.value))
  addTrajectoryArrowImage()
  const add = (layer: maplibregl.LayerSpecification) => { if (map && !map.getLayer(layer.id)) map.addLayer(layer) }
  add({ id: 'airport-zone-fill', type: 'fill', source: 'airport-zones', filter: ['==', ['get', 'kind'], 'restricted-zone'], paint: { 'fill-color': '#ffa039', 'fill-opacity': 0.055 } })
  add({ id: 'air-buffer-fill', type: 'fill', source: 'airport-zones', filter: ['==', ['get', 'kind'], 'air-buffer'], paint: { 'fill-color': '#c7dbe8', 'fill-opacity': .055 } })
  add({ id: 'air-buffer-line', type: 'line', source: 'airport-zones', filter: ['==', ['get', 'kind'], 'air-buffer'], paint: { 'line-color': '#d7edff', 'line-width': 2, 'line-dasharray': [4, 3], 'line-opacity': .9 } })
  add({ id: 'airport-zone-line', type: 'line', source: 'airport-zones', filter: ['==', ['get', 'kind'], 'restricted-zone'], paint: { 'line-color': '#ffa039', 'line-width': 2.6, 'line-opacity': .9 } })
  add({ id: 'runway-restricted-fill', type: 'fill', source: 'airport-zones', filter: ['==', ['get', 'kind'], 'runway-restricted-zone'], paint: { 'fill-color': '#ff2525', 'fill-opacity': 0.13 } })
  add({ id: 'runway-restricted-glow', type: 'line', source: 'airport-zones', filter: ['==', ['get', 'kind'], 'runway-restricted-zone'], paint: { 'line-color': '#ff2b2b', 'line-width': 9, 'line-opacity': .24, 'line-blur': 4 } })
  add({ id: 'runway-restricted-line', type: 'line', source: 'airport-zones', filter: ['==', ['get', 'kind'], 'runway-restricted-zone'], paint: { 'line-color': '#ff3030', 'line-width': 3.4, 'line-opacity': .98 } })
  addAirportPlaces(map)
  spatialLayerIds.forEach(add)
  const trajectoryLayout = { 'line-cap': 'round', 'line-join': 'round' } as const
  const trackFilter: maplibregl.FilterSpecification = ['==', ['get', 'kind'], 'track']
  add({ id: 'focused-alarm-trajectory-glow', type: 'line', source: 'focused-alarm-trajectory', filter: trackFilter, layout: trajectoryLayout, paint: { 'line-color': '#052743', 'line-width': 8, 'line-opacity': .85 } })
  add({ id: 'focused-alarm-trajectory-line', type: 'line', source: 'focused-alarm-trajectory', filter: trackFilter, layout: trajectoryLayout, paint: { 'line-color': '#69edff', 'line-width': 3, 'line-opacity': .96 } })
  add({
    id: 'focused-alarm-trajectory-direction', type: 'symbol', source: 'focused-alarm-trajectory',
    filter: ['==', ['get', 'kind'], 'direction'],
    layout: {
      'symbol-placement': 'line-center', 'icon-image': 'trajectory-arrow', 'icon-size': 1.4,
      'icon-rotation-alignment': 'map', 'icon-keep-upright': false,
      'icon-allow-overlap': true, 'icon-ignore-placement': true,
    },
  })
  const alarmColor: maplibregl.ExpressionSpecification = ['match', ['get', 'severity'], '一般', '#ffa039', '#ff5656']
  add({ id: 'aerial-alarm-extrusion', type: 'fill-extrusion', source: 'aerial-alarm-volumes', layout: { visibility: 'none' }, paint: { 'fill-extrusion-color': alarmColor, 'fill-extrusion-base': 2, 'fill-extrusion-height': ['get', 'height'], 'fill-extrusion-opacity': .2, 'fill-extrusion-vertical-gradient': true } })
  add({ id: 'aerial-alarm-base', type: 'line', source: 'aerial-alarm-volumes', layout: { visibility: 'none' }, paint: { 'line-color': alarmColor, 'line-width': 2, 'line-opacity': .95, 'line-blur': .2 } })

  registerMapEvents()
  syncAlarmMarkers(displayedAlarms.value)
  syncAuthorizedMarkers(displayedAuthorized.value)
  applyLayerVisibility('zone')
  applyLayerVisibility('buffer')
  applyLayerVisibility('runway')
  applyAlarmDimensionMode(mode.value)
}

let eventsRegistered = false
function registerMapEvents() {
  if (!map || eventsRegistered) return
  eventsRegistered = true
  const clickAlarm = (event: MapMouseEvent & { features?: MapGeoJSONFeature[] }) => {
    if (mode.value === '3d') selectMapAlarm(event.features?.[0]?.properties?.id)
  }
  map.on('click', 'aerial-alarm-extrusion', clickAlarm)
  map.on('mouseenter', 'aerial-alarm-extrusion', () => { if (map) map.getCanvas().style.cursor = 'pointer' })
  map.on('mouseleave', 'aerial-alarm-extrusion', () => { if (map) map.getCanvas().style.cursor = '' })
}

function applyLayerVisibility(key: keyof LayerState) {
  if (!map) return
  const ids = {
    zone: ['airport-zone-fill', 'airport-zone-line'],
    buffer: ['air-buffer-fill', 'air-buffer-line'],
    runway: ['runway-restricted-fill', 'runway-restricted-glow', 'runway-restricted-line'],
  }
  const visible = layers[key] && (key !== 'buffer' || mode.value === '3d')
  ids[key].forEach(id => { if (map?.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none') })
}

function applyAlarmDimensionMode(viewMode: '2d' | '3d') {
  if (!map) return
  const isThreeD = viewMode === '3d'
  displayedAlarms.value.forEach((alarm) => {
    const sourceVisible = isThreeD || (stationDetected(alarm) ? showStation.value : showDevice.value)
    const visible = Boolean(props.selected) || (alarmLayers[alarm.type] && sourceVisible)
    const twoDElement = twoDAlarmMarkers.get(alarm.id)?.getElement()
    const threeDElement = threeDAlarmMarkers.get(alarm.id)?.getElement()
    if (twoDElement) twoDElement.hidden = isThreeD || !visible
    if (threeDElement) threeDElement.style.display = isThreeD && visible ? '' : 'none'
  })

  const visibleAerialTypes = aerialAlarmTypes.filter(type => focusedTarget.value ? props.selected?.type === type : alarmLayers[type])
  const showAerialLayers = isThreeD && visibleAerialTypes.length > 0
  aerialAlarmLayerIds.forEach((id) => {
    if (!map?.getLayer(id)) return
    if (showAerialLayers) map.setFilter(id, ['in', ['get', 'type'], ['literal', visibleAerialTypes]])
    map.setLayoutProperty(id, 'visibility', showAerialLayers ? 'visible' : 'none')
  })
}

watch([showStation, showDevice], () => applyAlarmDimensionMode(mode.value))

function toggleAlarmLayer(type: TargetKind) {
  alarmLayers[type] = !alarmLayers[type]
  applyAlarmDimensionMode(mode.value)
}

function toggleAuthorizedLayer(type: AuthorizedTarget['type']) {
  authorizedLayers[type] = !authorizedLayers[type]
  if (!authorizedLayers[type] && selectedAuthorized.value?.type === type) selectedAuthorizedId.value = undefined
}

function toggleLayer(key: keyof LayerState) {
  layers[key] = !layers[key]
  applyLayerVisibility(key)
}

function ensureSatelliteLayer() {
  if (!map) return undefined
  if (!map.getSource('satellite-source')) {
    map.addSource('satellite-source', dashboardImagery)
  }
  // 栅格底图可能没有标注图层，卫星影像也要插在业务图层下方。
  const beforeId = map.getStyle().layers?.find(layer => layer.type === 'symbol' || layer.id === 'airport-zone-fill')?.id
  if (!map.getLayer('satellite-layer')) {
    map.addLayer({
      id: 'satellite-layer', type: 'raster', source: 'satellite-source',
      paint: {
        'raster-opacity': 1,
        'raster-contrast': .1,
        'raster-brightness-max': .94,
        'raster-fade-duration': 150,
      },
    }, beforeId)
  }
  return beforeId
}

function enable3D() {
  if (!map) return
  try {
    const beforeId = ensureSatelliteLayer()
    const vectorSourceId = Object.entries(map.getStyle().sources ?? {}).find(([, source]) => source.type === 'vector')?.[0]
    if (vectorSourceId && !map.getLayer('3d-buildings')) {
      try {
        map.addLayer({ id: '3d-buildings', type: 'fill-extrusion', source: vectorSourceId, 'source-layer': 'building', minzoom: 14, paint: { 'fill-extrusion-color': '#83b9cd', 'fill-extrusion-height': ['to-number', ['get', 'render_height'], ['to-number', ['get', 'height'], 8]], 'fill-extrusion-base': ['to-number', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': .58 } }, beforeId)
      } catch { /* 当前矢量样式无 building 图层时保持卫星+地形模式 */ }
    }
    if (!map.getSource('terrain-dem')) map.addSource('terrain-dem', {
      type: 'raster-dem',
      tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'],
      tileSize: 512,
      maxzoom: 12,
      encoding: 'terrarium',
      attribution: 'Terrain © Mapterhorn',
    })
    map.setTerrain({ source: 'terrain-dem', exaggeration: 1 })
    applyAlarmDimensionMode('3d')
  } catch (error) {
    console.warn('3D mode partial support:', error)
  }
}

function disable3D() {
  if (!map) return
  try { map.setTerrain(null) } catch { /* ignore */ }
  if (map.getLayer('3d-buildings')) map.removeLayer('3d-buildings')
  ensureSatelliteLayer()
  applyAlarmDimensionMode('2d')
}

watch(mode, (next) => {
  pinned.value = undefined
  showCameraControls.value = false
  if (!mapReady.value || !map) return
  applyLayerVisibility('buffer')
  next === '3d' ? enable3D() : disable3D()
  if (focusedTarget.value) focusTargetCamera(focusedTarget.value)
  else restoreOverview()
})

function focusTargetCamera(target: AlarmRecord | AuthorizedTarget, duration = 950, keepOrientation = false) {
  if (!map) return
  const threeD = mode.value === '3d'
  const view = threeD ? TOWER_VIEW : SATELLITE_2D_VIEW
  const camera = {
    bearing: threeD && keepOrientation ? map.getBearing() : view.bearing,
    pitch: threeD ? (keepOrientation ? map.getPitch() : 58) : view.pitch,
    duration,
  }
  const route = target.trajectory ?? []
  if (route.length < 2) {
    map.flyTo({ ...camera, center: target.coordinates, zoom: 17 })
    return
  }
  const bounds = new maplibregl.LngLatBounds(target.coordinates, target.coordinates)
  for (const point of route) bounds.extend(point)
  const style = getComputedStyle(map.getContainer())
  const leftPanel = parseFloat(style.getPropertyValue('--map-controls-left')) || 0
  const rightPanel = parseFloat(style.getPropertyValue('--map-controls-right')) || 0
  map.fitBounds(bounds, {
    ...camera, maxZoom: 17, linear: true,
    padding: { top: 145, bottom: 190, left: leftPanel + 110, right: rightPanel + 390 },
  })
}

function overview3D(container: HTMLElement, fov: number) {
  const style = getComputedStyle(container)
  const sideInset = Math.max(parseFloat(style.getPropertyValue('--map-controls-left')) || 0,
    parseFloat(style.getPropertyValue('--map-controls-right')) || 0)
  const header = container.closest('.dashboard-canvas')?.querySelector('.top-header')?.clientHeight ?? 0
  return vicinityCamera(container.clientWidth, container.clientHeight, sideInset, fov, -header / 2)
}

function restoreOverview(duration = 1050) {
  if (!map) return
  const container = map.getContainer()
  const style = getComputedStyle(container)
  const view = mode.value === '3d' ? overview3D(container, map.getVerticalFieldOfView())
    : groundOverview(container.clientWidth, container.clientHeight,
        parseFloat(style.getPropertyValue('--map-controls-left')) || 0,
        parseFloat(style.getPropertyValue('--map-controls-right')) || 0)
  map.easeTo({ ...view, duration })
}

function closeTargetFocus() {
  selectedAuthorizedId.value = undefined
  if (props.selected) emit('closeFocus')
}

function resetView() {
  if (focusedTarget.value) closeTargetFocus()
  else restoreOverview()
}

function setTowerView() {
  if (mode.value === '2d' || focusedTarget.value || !map) return resetView()
  map.easeTo({ ...TOWER_VIEW, offset: dashboardScreenOffset(map.getContainer().clientHeight, '3d'), duration: 850 })
}

function adjustCamera(pitchDelta: number, bearingDelta: number) {
  if (!map || !mapReady.value || mode.value !== '3d') return
  const pitch = Math.min(map.getMaxPitch(), Math.max(map.getMinPitch(), map.getPitch() + pitchDelta))
  if (bearingDelta !== 0) azimuthAtFullTurn.value = false
  map.jumpTo({ pitch, bearing: map.getBearing() + bearingDelta })
}

function slideCamera(axis: 'pitch' | 'bearing', event: Event) {
  if (!map || !mapReady.value || mode.value !== '3d') return
  const value = (event.currentTarget as HTMLInputElement).valueAsNumber
  if (axis === 'pitch') map.setPitch(value)
  else {
    azimuthAtFullTurn.value = value === MAX_AZIMUTH
    map.setBearing(value)
  }
}

function closeCameraControls() {
  showCameraControls.value = false
  cameraControlToggle.value?.focus()
}

function syncFocusTrajectory() {
  if (!map || !mapReady.value) return
  const route = focusedTarget.value?.trajectory ?? []
  const data = featureCollection(route.length > 1 ? [{
    type: 'Feature', properties: { kind: 'track' }, geometry: { type: 'LineString', coordinates: route },
  }, {
    type: 'Feature', properties: { kind: 'direction' }, geometry: { type: 'LineString', coordinates: route.slice(-2) },
  }] : [])
  const trajectorySource = map.getSource<GeoJSONSource>('focused-alarm-trajectory')
  void trajectorySource?.setData(data).catch((error) => {
    if (map) console.warn('告警轨迹更新失败', error)
  })
  if (route.length < 2) {
    trajectoryStartMarker?.remove()
    trajectoryStartMarker = undefined
    return
  }
  if (!trajectoryStartMarker) {
    const element = document.createElement('div')
    element.className = 'trajectory-start-marker'
    element.setAttribute('aria-hidden', 'true')
    trajectoryStartMarker = new maplibregl.Marker({ element, anchor: 'center' })
      .setLngLat(route[0]).addTo(map)
  } else trajectoryStartMarker.setLngLat(route[0])
}

function syncFocusSpatial() {
  if (!map || !mapReady.value) return
  void map.getSource<GeoJSONSource>('target-plan')?.setData(spatialFeatures(focusSpatial.value))
  for (const layer of spatialLayerIds) {
    if (map.getLayer(layer.id)) map.setLayoutProperty(layer.id, 'visibility', showSpatial.value ? 'visible' : 'none')
  }
}

function resizeMap() {
  map?.resize()
  if (mapReady.value && focusedTarget.value) focusTargetCamera(focusedTarget.value, 500, true)
  else if (mapReady.value) restoreOverview(350)
}

watch(() => props.pixelRatio, ratio => map?.setPixelRatio(ratio))

onMounted(async () => {
  await nextTick()
  if (!mapContainer.value) return
  try {
    const safeBaseStyle = await loadSafeBaseStyle()
    if (!mapContainer.value) return
    maplibregl.addProtocol(imageryProtocol, loadDashboardTile)
    const initialView = mode.value === '3d' ? overview3D(mapContainer.value, 36.87) : SATELLITE_2D_VIEW
    const mapInstance = new maplibregl.Map({
      container: mapContainer.value,
      pixelRatio: props.pixelRatio,
      style: safeBaseStyle,
      center: initialView.center,
      zoom: initialView.zoom,
      pitch: initialView.pitch,
      bearing: initialView.bearing,
      maxPitch: MAX_MAP_PITCH,
      localIdeographFontFamily: "'Microsoft YaHei', 'PingFang SC', sans-serif",
      attributionControl: { compact: true },
    })
    map = mapInstance
    currentBearing.value = Math.round(mapInstance.getBearing())
    currentPitch.value = Math.round(mapInstance.getPitch())
    mapInstance.on('zoom', () => { overviewScale.value = mapInstance.getZoom() < 14.3 })
    mapInstance.on('moveend', placeAuthorizedCaptions)
    // 样式就绪后即可添加卫星和分区，避免等待全景内所有矢量瓦片下载完成。
    mapInstance.once('style.load', () => {
      addBusinessLayers()
      mapReady.value = true
      if (mode.value === '3d') enable3D()
      else disable3D()
      syncFocusTrajectory()
      syncFocusSpatial()
      if (focusedTarget.value) focusTargetCamera(focusedTarget.value)
      else restoreOverview(0)
      emit('mapReady')
    })
    mapInstance.on('rotate', () => {
      currentBearing.value = Math.round(mapInstance.getBearing())
      if (currentBearing.value !== 0) azimuthAtFullTurn.value = false
    })
    mapInstance.on('pitch', () => { currentPitch.value = Math.round(mapInstance.getPitch()) })
    mapInstance.on('error', (event) => {
      if (!mapReady.value) mapError.value = '在线地图暂时无法加载，请检查网络连接或地图服务配置。'
      console.warn('Map resource error', event.error)
    })
  } catch (error) {
    mapError.value = '地图初始化失败，请检查浏览器 WebGL 支持。'
    console.error(error)
  }
})

onBeforeUnmount(() => {
  if (map?.getLayer('airport-vicinity')) map.removeLayer('airport-vicinity')
  trajectoryStartMarker?.remove()
  twoDAlarmMarkers.forEach(marker => marker.remove())
  twoDAlarmMarkers.clear()
  threeDAlarmMarkers.forEach(marker => marker.remove())
  threeDAlarmMarkers.clear()
  authorizedMarkers.forEach(marker => marker.remove())
  authorizedMarkers.clear()
  outsideMarkers.forEach(marker => marker.remove())
  outsideMarkers.clear()
  clearRunwayCodes()
  map?.remove()
  maplibregl.removeProtocol(imageryProtocol)
  map = undefined
})
watch(displayedAlarms, updateAlarmPositions)
watch(displayedAuthorized, (targets) => {
  if (mapReady.value) syncAuthorizedMarkers(targets)
})
watch(() => props.authorizedTargets, (targets) => {
  if (selectedAuthorizedId.value && !targets.some(target => target.id === selectedAuthorizedId.value)) selectedAuthorizedId.value = undefined
})
watch(selectedAuthorizedId, () => { selectedAdmissionId.value = '' })
watch(() => props.selected?.id, (id) => {
  if (id) selectedAuthorizedId.value = undefined
})
watch(focusedTarget, (target, previous) => {
  if (!mapReady.value) return
  syncFocusTrajectory()
  if (!target) restoreOverview()
  else if (target.id !== previous?.id) focusTargetCamera(target)
  else if (target.coordinates !== previous.coordinates) focusTargetCamera(target, 500, true)
})
watch([focusSpatial, showSpatial], syncFocusSpatial)
watch([mapReady, isVicinityView], ([ready, active]) => {
  if (!ready || !map) return
  if (active && !map.getLayer('airport-vicinity')) map.addLayer(createVicinityLayer(map, vicinityVisible, trafficVisible, () => layers.buffer))
  if (!active && map.getLayer('airport-vicinity')) map.removeLayer('airport-vicinity')
})
watch([vicinityVisible, trafficVisible, () => layers.buffer], () => map?.triggerRepaint())
watch([mapContainer, alarmFocusWindow, cameraDock], ([container, panel, dock], _previous, onCleanup) => {
  if (!container || !panel) return

  const fitWindow = () => {
    const mapHeight = container.clientHeight
    const panelHeight = panel.offsetHeight
    if (!mapHeight || !panelHeight) return

    const inset = Math.min(12, (mapHeight - 1) / 2)
    const navHeight = parseFloat(getComputedStyle(container).getPropertyValue('--monitor-nav-height')) || 0
    const bottom = mapHeight - (dock?.offsetHeight ?? 0) - 24 - inset
    const scale = Math.min(1, (bottom - navHeight - inset) / panelHeight)
    const top = Math.max(navHeight + inset, Math.min(mapHeight / 2 - 75, bottom - panelHeight * scale))
    panel.style.setProperty('--alarm-focus-top', `${top}px`)
    panel.style.setProperty('--alarm-focus-scale', String(scale))
  }

  fitWindow()
  const observer = new ResizeObserver(fitWindow)
  observer.observe(container)
  observer.observe(panel)
  if (dock) observer.observe(dock)
  onCleanup(() => observer.disconnect())
}, { flush: 'post' })
defineExpose({ resizeMap })
</script>

<template>
  <section class="map-dashboard">
    <div ref="mapContainer" class="map-container" :class="{ 'vicinity-overview': isVicinityView && overviewScale }" />
    <div class="map-vignette" />
    <section v-if="selectedAuthorized" ref="alarmFocusWindow" class="alarm-focus-window alarm-with-actions authorized-focus-window" aria-label="授权信息" @keydown.esc.stop="closeTargetFocus">
      <header>
        <PersonStanding v-if="selectedAuthorized.type === '人员'" class="authorized-target-icon" :size="19" aria-hidden="true" />
        <Car v-else class="authorized-target-icon" :size="19" aria-hidden="true" />
        <strong>授权{{ selectedAuthorized.type }}</strong>
        <button type="button" aria-label="关闭授权信息" title="关闭授权信息并恢复视角" @click="closeTargetFocus"><X :size="18" /></button>
      </header>
      <dl class="authorized-detail">
        <div v-for="[label, value] in authorizedDetails" :key="label">
          <dt>{{ label }}</dt><dd>{{ value || '待录入' }}</dd>
        </div>
      </dl>
      <section v-if="selectedAdmission" class="authorized-admission" aria-label="准入授权">
        <h3>准入授权</h3>
        <select v-if="selectedAuthorized.admissions && selectedAuthorized.admissions.length > 1" aria-label="选择准入授权"
          :value="selectedAdmission.id" @change="selectedAdmissionId = ($event.target as HTMLSelectElement).value">
          <option v-for="admission in selectedAuthorized.admissions" :key="admission.id" :value="admission.id">
            {{ admission.scheme }} · {{ admission.period }}
          </option>
        </select>
        <dl class="authorized-detail">
          <div><dt>授权区域</dt><dd>{{ selectedAdmission.areas }}</dd></div>
          <div><dt>授权方式</dt><dd>{{ selectedAdmission.scheme }}</dd></div>
          <div><dt>准入规则</dt><dd>{{ selectedAdmission.rule }}</dd></div>
          <div><dt>生效时段</dt><dd>{{ selectedAdmission.period }}</dd></div>
          <div><dt>授权人员</dt><dd>{{ selectedAdmission.operator }}</dd></div>
          <div v-if="selectedAdmission.plan"><dt>关联方案</dt><dd>{{ selectedAdmission.plan.name }} · {{ versionLabel(selectedAdmission.plan.version) }}</dd></div>
          <div v-if="focusSpatial.length"><dt>空间限制</dt><dd>{{ focusSpatial.map(item => spatialLabels[item.kind] + ' ' + item.name).join('、') }}</dd></div>
        </dl>
      </section>
      <div v-if="(selectedAuthorized.trajectory?.length ?? 0) > 1" class="alarm-focus-track"><i />箭头表示移动方向</div>
      <div v-else class="alarm-focus-track">暂无移动轨迹</div>
      <button v-if="runwayDevice" class="runway-link" @click="emit('runway',runwayDevice)">查看关联跑道作业 ›</button>
      <AlarmActions :key="selectedAuthorized.id" :target="selectedAuthorized"
        :tracking="trackingFocus" @track="toggleTracking"
        :revocation-permit-id="selectedAdmission?.id!=='runway'&&canRevokeAuthorization(selectedAuthorized) ? selectedAdmission?.id : undefined"
        @revoke="(id, permitId) => emit('revokeAuthorization', id, permitId)" />
    </section>
    <section v-else-if="selected" ref="alarmFocusWindow" class="alarm-focus-window alarm-with-actions"
      :data-severity="selected.severity" aria-label="告警信息" @keydown.esc.stop="emit('closeFocus')">
      <header>
        <PersonStanding v-if="selected.type === '人员'" class="person-alarm-icon" :size="19" aria-hidden="true" />
        <strong>{{ selected.type }}告警</strong>
        <template v-if="isAerial(selected.type)">
          <span class="severity" :data-severity="selected.severity">{{ selected.severity }}</span>
          <span class="alarm-focus-status" :data-status="selected.status">{{ selected.status }}</span>
        </template>
        <button type="button" aria-label="关闭告警信息并恢复视角" title="关闭告警信息并恢复视角" @click="emit('closeFocus')"><X :size="18" /></button>
      </header>
      <dl v-if="selected.type === '人员'" class="alarm-identity ground-identity">
        <div><dt>姓名</dt><dd>{{ selected.name || '未识别' }}</dd></div>
        <div><dt>号码</dt><dd>{{ selected.phone || '未识别' }}</dd></div>
        <div><dt>部门</dt><dd>{{ selected.department || '未识别' }}</dd></div>
      </dl>
      <dl v-else-if="selected.type === '车辆'" class="alarm-identity ground-identity">
        <div><dt>部门</dt><dd>{{ selected.department || selected.vehicleContext?.department || '未识别' }}</dd></div>
        <div><dt>呼号</dt><dd>{{ selected.callSign || '未识别' }}</dd></div>
      </dl>
      <template v-else>
        <p>{{ selected.summary }}</p>
        <button v-if="runwayDevice" class="runway-link" @click="emit('runway',runwayDevice)">查看关联跑道作业 ›</button>
        <dl v-if="selected.ruleContext" class="alarm-identity">
          <div><dt>触发规则</dt><dd>{{ triggerLabels[selected.ruleContext.trigger] }}</dd></div>
          <div v-if="selected.ruleContext.plan"><dt>关联方案</dt><dd>{{ selected.ruleContext.plan.name }} · {{ versionLabel(selected.ruleContext.plan.version) }}</dd></div>
          <div v-if="selected.ruleContext.distance !== undefined"><dt>偏离距离</dt><dd>{{ selected.ruleContext.distance.toFixed(1) }} 米</dd></div>
        </dl>
        <div class="alarm-focus-meta">
          <time :datetime="selected.date ? `${selected.date}T${selected.time}` : selected.time">{{ focusedAlarmTime }}</time>
          <span v-if="focusedPositionLabel">{{ focusedPositionLabel }}</span>
        </div>
        <div v-if="(selected.trajectory?.length ?? 0) > 1" class="alarm-focus-track"><i />箭头表示移动方向</div>
        <div v-else class="alarm-focus-track">暂无移动轨迹</div>
      </template>
      <AlarmActions v-if="selected.status === '未处置'" :key="selected.id" :target="selected" :authorization-options="authorizationOptions"
        :tracking="trackingFocus" @track="toggleTracking"
        :allow-disposition="canReviewAlarms" @action="emit('alarmAction', $event)" />
    </section>

    <div class="map-right-controls" :class="{ 'camera-panel-open': showCameraControls }">
      <div id="dashboard-map-tools" class="map-tools" role="group" aria-label="地图及跑道快捷操作">
        <div v-if="mode === '3d'" class="camera-controls" @keydown.esc.stop="closeCameraControls">
          <button
            ref="cameraControlToggle"
            class="camera-control-toggle"
            type="button"
            title="视角调整"
            aria-label="视角调整"
            :aria-expanded="showCameraControls"
            aria-controls="map-camera-controls"
            :disabled="!mapReady"
            @click="showCameraControls = !showCameraControls"
          ><Rotate3D :size="20" aria-hidden="true" /></button>
          <div v-show="showCameraControls" id="map-camera-controls" class="camera-control-panel" role="group" aria-label="三维视角调整">
            <span class="camera-control-values">俯仰 {{ currentPitch }}° · 方位 {{ cameraAzimuth }}°</span>
            <div class="camera-control-row">
              <button type="button" title="减小俯仰角" aria-label="减小俯仰角" @click="adjustCamera(-PITCH_STEP, 0)"><ChevronDown :size="31" aria-hidden="true" /></button>
              <div class="camera-range-control">
                <label for="camera-pitch">俯仰角 <b>{{ currentPitch }}°</b></label>
                <input
                  id="camera-pitch"
                  type="range"
                  min="0"
                  :max="MAX_MAP_PITCH"
                  :value="currentPitch"
                  aria-label="俯仰角"
                  :aria-valuetext="`${currentPitch} 度`"
                  :style="{ '--camera-progress': `${currentPitch / MAX_MAP_PITCH * 100}%` }"
                  @input="slideCamera('pitch', $event)"
                />
                <div class="camera-range-ticks" aria-hidden="true">
                  <span v-for="tick in pitchTicks" :key="tick" :style="{ left: `${tick / MAX_MAP_PITCH * 100}%` }">{{ tick }}°</span>
                </div>
              </div>
              <button type="button" title="增大俯仰角" aria-label="增大俯仰角" @click="adjustCamera(PITCH_STEP, 0)"><ChevronUp :size="31" aria-hidden="true" /></button>
            </div>
            <div class="camera-control-row">
              <button type="button" title="向左旋转视角" aria-label="向左旋转视角" @click="adjustCamera(0, -BEARING_STEP)"><RotateCcw :size="28" aria-hidden="true" /></button>
              <div class="camera-range-control">
                <label for="camera-bearing">方位角 <b>{{ cameraAzimuth }}°</b></label>
                <input
                  id="camera-bearing"
                  type="range"
                  min="0"
                  :max="MAX_AZIMUTH"
                  :value="cameraAzimuth"
                  aria-label="方位角"
                  :aria-valuetext="`${cameraAzimuth} 度`"
                  :style="{ '--camera-progress': `${cameraAzimuth / MAX_AZIMUTH * 100}%` }"
                  @input="slideCamera('bearing', $event)"
                />
                <div class="camera-range-ticks" aria-hidden="true">
                  <span v-for="tick in azimuthTicks" :key="tick" :style="{ left: `${tick / MAX_AZIMUTH * 100}%` }">{{ tick }}°</span>
                </div>
              </div>
              <button type="button" title="向右旋转视角" aria-label="向右旋转视角" @click="adjustCamera(0, BEARING_STEP)"><RotateCw :size="28" aria-hidden="true" /></button>
            </div>
          </div>
        </div>
        <button type="button" title="恢复跑道水平构图" @click="setTowerView"><Navigation :size="19" :style="{ transform: `rotate(${-currentBearing}deg)` }" /></button>
        <button type="button" title="放大" @click="map?.zoomIn({ duration: 300 })"><Plus :size="20" /></button>
        <button type="button" title="缩小" @click="map?.zoomOut({ duration: 300 })"><Minus :size="20" /></button>
        <button type="button" :title="mode === '3d' ? '恢复分区全景' : '恢复机场全景'" @click="resetView"><RotateCcw :size="18" /></button>
      </div>
    </div>

    <div class="map-bottom-controls">
      <div class="layer-control" :class="{ collapsed: !showLayers }">
        <button type="button" class="layer-heading" :aria-expanded="showLayers" aria-controls="map-layer-list" @click="showLayers = !showLayers">
          <span><Layers3 :size="18" />地图图层</span><ChevronDown :size="16" />
        </button>
        <div v-show="showLayers" id="map-layer-list" class="layer-list">
          <label><input :checked="layers.zone" type="checkbox" @change="toggleLayer('zone')" /><span class="layer-swatch zone" />围界区</label>
          <label><input :checked="layers.runway" type="checkbox" @change="toggleLayer('runway')" /><span class="layer-swatch runway" />跑道禁区</label>
          <label v-for="item in alarmLayerOptions" :key="item.type">
            <input :checked="alarmLayers[item.type]" type="checkbox" @change="toggleAlarmLayer(item.type)" />
            <component :is="item.icon" class="layer-alarm-icon" :class="mode === '3d' ? 'air-alert-icon' : item.colorClass" aria-hidden="true" />
            {{ item.type }}告警
          </label>
          <template v-if="mode === '2d'">
            <label><input v-model="showStation" type="checkbox" /><i class="layer-swatch legend-station" />基站探测</label>
            <label><input v-model="showDevice" type="checkbox" /><i class="layer-swatch legend-device" />定位设备</label>
          </template>
          <template v-if="isVicinityView">
            <label v-for="item in trafficOptions" :key="item.type + '航迹'">
              <input v-model="trafficVisible[item.type]" type="checkbox" />
              <component :is="item.icon" class="layer-alarm-icon" :style="{ color: flightColors[item.type] }" aria-hidden="true" />
              {{ item.type }}航迹
            </label>
          </template>
          <label v-for="item in authorizedLayerOptions" :key="'授权' + item.type">
            <input :checked="authorizedLayers[item.type]" type="checkbox" @change="toggleAuthorizedLayer(item.type)" />
            <component :is="item.icon" class="layer-alarm-icon authorized-target-icon" aria-hidden="true" />
            授权{{ item.type }}
          </label>
          <label title="按应急救援方格网图估算位置，放大查看机位等细节"><input v-model="showPlaces" type="checkbox" /><MapPin :size="14" color="#abf4ff" />机场点位</label>
          <label v-if="mode === '2d'"><input v-model="showOutside" type="checkbox" /><i class="layer-swatch legend-outside" />围界外目标</label>
          <label v-else><input :checked="layers.buffer" type="checkbox" @change="toggleLayer('buffer')" /><span class="layer-swatch air-buffer" />缓冲区</label>
          <template v-if="isVicinityView">
            <label v-for="zone in vicinityZones" :key="zone.id" class="zone-layer"
              :title="zone.id === 'A' ? '相对机场标高' : '相对机场标高，局部顶面随地形估算抬升'">
              <input v-model="vicinityVisible[zone.id]" type="checkbox" />
              <span class="layer-swatch" :style="{ color: zone.color }" />{{ zone.id }} 区
              <span class="zone-height">+{{ zone.height }} m</span>
            </label>
          </template>
          <label v-if="focusSpatial.length"><input v-model="showSpatial" type="checkbox" /><span class="layer-swatch zone" />方案空间规则</label>
          <div class="layer-severity">
            <span><i class="legend-severity" data-severity="严重" />严重告警</span>
            <span><i class="legend-severity" data-severity="一般" />一般告警</span>
          </div>
        </div>
      </div>
      <div ref="cameraDock" class="camera-dock">
        <TrackingCamera v-model:visible="cameraVisible" :target="pinnedTarget ?? latestAlarm"
          :manual="!!pinnedTarget" @resume="pinned = undefined" />
      </div>
    </div>
    <div v-if="!mapReady && !mapError" class="map-loading"><span /><b>正在连接真实在线地图</b><small>加载机场矢量、卫星与地形数据...</small></div>
    <button v-if="mapError" class="map-error" @click="mapError = ''">{{ mapError }}</button>
  </section>
</template>

<style scoped>
.runway-link{cursor:pointer;color:#72e8ff;border:1px solid #2188b5;background:#0b3357;border-radius:5px;padding:6px 12px}
.layer-swatch.air-buffer {
  border: 1px dashed #d7edff;
  border-radius: 1px;
  background: rgba(199, 219, 232, .24);
}
.air-alert-icon { color: #ff9463; }
.layer-list .zone-layer { gap: 5px; padding-right: 6px; white-space: nowrap; }
.zone-layer .layer-swatch { flex: none; }
.zone-height { color: #abd9f4; font-variant-numeric: tabular-nums; margin-left: auto; }
.map-container :deep(.air-overlay) {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}
.map-container :deep(.air-zone-label), .map-container :deep(.air-flight) {
  position: absolute;
  top: 0;
  left: 0;
}
.map-container :deep(.air-zone-label) {
  white-space: pre;
  font: 600 15px/1.4 'Microsoft YaHei', sans-serif;
  letter-spacing: .4px;
  padding: 3px 12px;
  border-radius: 5px;
  color: color-mix(in srgb, var(--zone-color), white 39%);
  border: 1px solid color-mix(in srgb, var(--zone-color) 65%, transparent);
  background: linear-gradient(110deg, #011323c7, #041e33a8);
  text-shadow: 0 1px 3px #001221;
  box-shadow: 0 2px 9px #00132140;
  opacity: .91;
}
.map-container :deep(.air-flight) {
  width: 34px;
  height: 34px;
  padding: 5px;
  border-radius: 50%;
  background: #041b2cec;
  border: 1.5px solid currentColor;
  box-shadow: 0 0 12px currentColor, inset 0 0 7px currentColor;
}
.map-container :deep(.air-flight svg) {
  width: 100%;
  height: 100%;
  fill: none;
  stroke: currentColor;
  stroke-width: 3.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.map-container :deep(.air-overlay polyline) {
  fill: none;
  stroke-width: 2.4;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-dasharray: 6 5;
  filter: drop-shadow(0 1px 2px #001e30);
}
.camera-controls { position: relative; }
.map-right-controls.camera-panel-open { z-index: 8; }

.camera-control-panel {
  position: absolute;
  top: 0;
  right: calc(100% + 8px);
  width: 486px;
  padding: 0 15px 14px;
  border: 2px solid #27caff;
  border-radius: 15px;
  background: radial-gradient(ellipse at 50% 108%, #0d5078b3, transparent 66%), #092842f7;
  box-shadow: 0 6px 24px #0009, inset 0 0 18px #13b9ff20;
  color: #ecf8ff;
  font-variant-numeric: tabular-nums;
}

.camera-control-values {
  display: block;
  padding: 13px 0;
  font-size: 24px;
  line-height: 1.25;
  text-align: center;
}

.camera-control-row {
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr) 52px;
  align-items: center;
  gap: 16px;
  padding: 13px 0 12px;
  background: linear-gradient(90deg, transparent, #199de3c4 32%, #70eafa 50%, #199de3c4 68%, transparent) top / 100% 1px no-repeat;
}

.camera-control-panel button {
  display: grid;
  place-items: center;
  width: 52px;
  height: 52px;
  padding: 0;
  border: 1px solid #33cbff;
  border-radius: 9px;
  background: #123c5b;
  color: #f3fbff;
  box-shadow: inset 0 0 8px #24bfff25;
  cursor: pointer;
}

.camera-control-panel button:hover { border-color: #41e5ff; background: #0c527b; }
.camera-control-panel button:active { background: #10648b; }
.camera-range-control label { display: block; margin-bottom: 6px; font-size: 18px; text-align: center; }
.camera-range-control label b { margin-left: 12px; padding-left: 12px; border-left: 1px solid #4a95bd; color: #20e1ff; }

.camera-range-control input {
  --camera-track: linear-gradient(180deg, #ffffff38, transparent 64%), linear-gradient(to right, #00b4fe var(--camera-progress), #102e48 var(--camera-progress));
  appearance: none;
  display: block;
  width: 100%;
  height: 24px;
  margin: 0;
  background: transparent;
  cursor: pointer;
}

.camera-range-control input::-webkit-slider-runnable-track { height: 9px; border-radius: 8px; background: var(--camera-track); box-shadow: inset 0 0 0 1px #49bbec; }
.camera-range-control input::-moz-range-track { height: 9px; border-radius: 8px; background: var(--camera-track); box-shadow: inset 0 0 0 1px #49bbec; }
.camera-range-control input::-webkit-slider-thumb { appearance: none; width: 20px; height: 20px; margin-top: -5.5px; border: 3px solid #1dc6ff; border-radius: 50%; background: #f6fcff; box-shadow: 0 0 9px #05afffc4; }
.camera-range-control input::-moz-range-thumb { box-sizing: border-box; width: 20px; height: 20px; border: 3px solid #1dc6ff; border-radius: 50%; background: #f6fcff; box-shadow: 0 0 9px #05afffc4; }

.camera-range-ticks { position: relative; height: 23px; margin-inline: 10px; color: #d8efff; font-size: 11px; }
.camera-range-ticks span { position: absolute; transform: translateX(-50%); text-align: center; white-space: nowrap; }
.camera-range-ticks span::before { display: block; width: 1px; height: 5px; margin: 0 auto 2px; background: #74caf5; content: ''; }

.map-container :deep(.authorized-target-marker) {
  z-index: 1;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
}

.map-container :deep(.authorized-pin) {
  display: grid;
  place-items: center;
  width: 29px;
  height: 29px;
  margin-bottom: 6px;
  border: 2px solid #b5ffd7;
  border-radius: 50%;
  background: #167b4f;
  color: var(--authorized-target-color);
}

.map-container :deep(.authorized-target-marker::after) {
  position: absolute;
  bottom: 0;
  left: 9px;
  border: 6px solid transparent;
  border-bottom: 0;
  border-top: 8px solid #b5ffd7;
  content: '';
}

.map-container :deep(.authorized-target-marker svg) {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 4;
}

.map-container :deep(.authorized-caption) {
  position: absolute;
  top: 0;
  left: calc(100% + 5px);
  display: grid;
  gap: 1px;
  inline-size: max-content;
  max-inline-size: 222px;
  padding: 3px 6px;
  border: 1px solid #6bdd9bb3;
  border-radius: 4px;
  background: #093227ed;
  color: #bcffda;
  font: 13px/1.2 'Microsoft YaHei', 'PingFang SC', sans-serif;
  text-align: left;
  overflow-wrap: anywhere;
}

.map-container :deep(.authorized-caption small) { color: #eefbf3; font-size: 12px; }
.map-container :deep(.caption-above .authorized-caption) {
  top: auto;
  bottom: calc(100% + 6px);
  left: 50%;
  transform: translateX(-50%);
}
.vicinity-overview :deep(.alarm-3d-scene) { transform: scale(.34); }
.map-container :deep(.alarm-3d-reticle > .flying-bird) {
  width: 56px;
  height: 54px;
  filter: drop-shadow(0 1px 2px #001527);
}
.map-container :deep(.alarm-3d-marker) { z-index: 1; }
.map-container :deep(.air-overlay.compact .air-zone-label) { padding: 2px 7px; font-size: 13px; }
.map-container :deep(.air-overlay.compact .air-flight) { width: 28px; height: 28px; padding: 4px; }

.map-container :deep(.trajectory-start-marker) {
  z-index: 2;
  width: 17px;
  height: 17px;
  border: 3px solid #fff4c8;
  border-radius: 50%;
  background: #f0a43a;
  box-shadow: 0 0 0 3px #543012, 0 0 10px #ffc255;
  pointer-events: none;
}

.alarm-focus-window {
  position: absolute;
  z-index: 7;
  top: 50%;
  right: calc(56px + var(--map-controls-right, 0px));
  transform: translateY(-50%);
  transition: right .32s ease;
  width: 258px;
  padding: 10px 12px 12px;
  border: 1px solid #267da7;
  border-radius: 8px;
  background: #061e36f5;
  box-shadow: 0 4px 16px #0009, inset 0 0 14px #2bd5ff16;
  color: #eaf8ff;
  font: 14px/1.45 'Microsoft YaHei', 'PingFang SC', system-ui, sans-serif;
}

.alarm-focus-window .ground-identity > div { grid-template-columns: 52px 1fr; }
.layer-list .legend-station { transform: rotate(45deg); border: 1.5px solid #78f4ff; border-radius: 2px; background: #074867; }
.layer-list .legend-device { border: 1.5px dashed #fff; }
.layer-list .legend-outside { background: #7994aa; border: 1px solid #c7e5f9; border-radius: 50%; }
.layer-severity {
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: 1fr 1fr;
  margin: 5px 10px 0;
  padding: 9px 0 4px;
  border-top: 1px solid #1a5277;
  font-size: 12px;
}
.layer-severity span { display: flex; align-items: center; justify-content: center; gap: 8px; }
.legend-severity {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: rgb(var(--alarm-rgb));
  box-shadow: 0 0 6px rgb(var(--alarm-rgb) / .7);
}
.alarm-focus-window header { display: flex; align-items: center; gap: 8px; }
.alarm-focus-window header strong { font-size: 18px; }
.alarm-focus-window header button {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  margin-left: auto;
  padding: 0;
  border: 1px solid #29749d;
  border-radius: 5px;
  background: #0b304d;
  cursor: pointer;
}
.alarm-focus-window header button:hover { background: #144665; }
.alarm-focus-window p { margin: 7px 0; }
.alarm-with-actions {
  top: var(--alarm-focus-top, calc(50% - 75px));
  width: 292px;
  overflow-wrap: anywhere;
  transform: scale(var(--alarm-focus-scale, 1));
  transform-origin: top right;
}
.alarm-focus-meta { display: flex; flex-wrap: wrap; gap: 4px 10px; color: #b5d7ec; font-size: 13px; }
.alarm-focus-status { font-size: 12px; font-weight: 700; white-space: nowrap; }
.alarm-focus-status[data-status="未处置"] { color: #ffe28a; }
.alarm-focus-status[data-status="已处置"] { color: #77ebad; }
.alarm-focus-status[data-status="误报"] { color: #c3b6e8; }
.alarm-focus-track { display: flex; align-items: center; gap: 7px; margin-top: 8px; color: #b5d7ec; font-size: 12px; }
.alarm-focus-track i { width: 18px; height: 2px; border-radius: 2px; background: #69edff; box-shadow: 0 0 5px #69edff66; }
.authorized-focus-window { width: 292px; border-color: #439d70; }
.authorized-focus-window header strong { color: #96f7bc; }
.authorized-admission { margin-top: 12px; padding-top: 8px; border-top: 1px solid #347b63; }
.authorized-admission h3 { margin: 0; color: #96f7bc; font-size: 14px; }
.authorized-admission select { width: 100%; margin-top: 8px; padding: 4px; border: 1px solid #347b63; border-radius: 5px; background: #0b304d; color: inherit; }
.authorized-detail, .alarm-identity { display: grid; gap: 7px; margin: 12px 0 0; }
:is(.authorized-detail, .alarm-identity) > div { display: grid; grid-template-columns: 116px minmax(0, 1fr); align-items: baseline; gap: 5px; }
:is(.authorized-detail, .alarm-identity) dt { color: #b5d7cc; }
:is(.authorized-detail, .alarm-identity) dd { margin: 0; overflow-wrap: anywhere; }
.alarm-identity { gap: 4px; margin-top: 8px; font-size: 13px; }
</style>
