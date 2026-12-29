<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { Crosshair, Layers3, Minus, Plus, RotateCcw } from 'lucide-vue-next'
import * as maplibre from 'maplibre-gl'
import type { GeoJSONSource, GeoJSONSourceSpecification, StyleSpecification } from 'maplibre-gl'
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { alarmTypeSvg } from '@/data/alarmMapIcons'
import { controlledPerimeter, runwayRestrictedArea } from '@/data/airportZones'
import { satelliteRasterSource, streetRasterSource } from '@/data/mapBaseSources'
import { AIRPORT_CENTER } from '@/data/mock'
import type { AlarmRecord, AlarmTrackSample } from '@/types'
import { admissionMapLayers } from '@/data/admissionMapLayers'
import { evaluateSpatial, spatialFeatures } from '@/data/admissionSpatial'

const props = defineProps<{ alarm: Pick<AlarmRecord,'coordinates'|'type'|'ruleContext'|'riskHistory'> & {severity?:AlarmRecord['severity']}; samples: AlarmTrackSample[]; index: number }>()
const emit = defineEmits<{ point: [index: number] }>()
const host = ref<HTMLDivElement>()
const basemap = ref<'satellite' | 'street'>('satellite')
const layers = reactive({ zones: true, target: true, route: true })
const showLayers = ref(false)
const ready = ref(false)
const mapMessage = ref('')
let map: maplibre.Map | undefined
let marker: maplibre.Marker | undefined
let resize: ResizeObserver | undefined
let markerButton: HTMLButtonElement | undefined

type GeoData = NonNullable<Exclude<GeoJSONSourceSpecification['data'], string>>
type Feature = Extract<GeoData, { type: 'Feature' }>
const collection = (features: Feature[]): GeoData => ({ type: 'FeatureCollection', features })
const zoneData = collection([
  { type: 'Feature', properties: { risk: 'perimeter' }, geometry: { type: 'Polygon', coordinates: [controlledPerimeter] } },
  { type: 'Feature', properties: { risk: 'runway' }, geometry: { type: 'Polygon', coordinates: [runwayRestrictedArea] } },
])
const zoneColor: maplibre.ExpressionSpecification = ['match', ['get', 'risk'], 'runway', '#ed3434', '#f79b36']
const planLayers = admissionMapLayers('alarm-plan')

function position() {
  return props.samples[props.index]?.coordinates ?? props.alarm.coordinates
}

function trackData() {
  const features: Feature[] = []
  props.samples.forEach((sample, index) => {
    const kind = index === 0 ? 'start' : index === props.samples.length - 1 ? 'end' : 'point'
    features.push({ type: 'Feature', properties: { kind, index }, geometry: { type: 'Point', coordinates: sample.coordinates } })
    if (index && !sample.breakBefore) {
      const context = props.alarm.ruleContext
      const routes = context?.rules.filter(rule => rule.kind === 'route') ?? []
      const tone = !routes.length ? 'default' : evaluateSpatial(routes, sample.coordinates, 'valid') ? 'deviation' : 'normal'
      features.push({
        type: 'Feature', properties: { kind: 'segment', tone },
        geometry: { type: 'LineString', coordinates: [props.samples[index - 1].coordinates, sample.coordinates] },
      })
    }
  })
  if (props.alarm.ruleContext) {
    features.push({ type: 'Feature', properties: { kind: 'trigger', index: -1 },
      geometry: { type: 'Point', coordinates: props.alarm.ruleContext.position } })
  }
  props.alarm.riskHistory?.forEach((change, index) => {
    if (index && change.severity !== '严重') return
    const sampleIndex = props.samples.findIndex(sample => sample.at === change.at &&
      sample.coordinates[0] === change.coordinates[0] && sample.coordinates[1] === change.coordinates[1])
    features.push({
      type: 'Feature', properties: { kind: index ? 'upgrade' : 'trigger', index: sampleIndex },
      geometry: { type: 'Point', coordinates: change.coordinates },
    })
  })
  return collection(features)
}

function displayStyle(): StyleSpecification {
  return {
    version: 8,
    sources: {
      satellite: satelliteRasterSource,
      street: streetRasterSource,
      zones: { type: 'geojson', data: zoneData },
      'alarm-plan': { type: 'geojson', data: spatialFeatures(props.alarm.ruleContext?.rules ?? []) },
      track: { type: 'geojson', data: trackData() },
    },
    layers: [
      { id: 'street', type: 'raster', source: 'street', layout: { visibility: 'none' } },
      { id: 'satellite', type: 'raster', source: 'satellite' },
      { id: 'zone-fill', type: 'fill', source: 'zones', paint: {
        'fill-color': zoneColor, 'fill-opacity': ['match', ['get', 'risk'], 'runway', .2, .11],
      } },
      { id: 'zone-outline', type: 'line', source: 'zones', paint: { 'line-color': zoneColor, 'line-width': 2.5 } },
      ...planLayers,
      { id: 'track-line', type: 'line', source: 'track', filter: ['==', ['get', 'kind'], 'segment'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['match', ['get', 'tone'], 'normal', '#25cf8c', 'deviation', '#ff4747', '#19c6ee'], 'line-width': 3.5 } },
      { id: 'track-points', type: 'circle', source: 'track', filter: ['!=', ['get', 'kind'], 'segment'],
        paint: {
          'circle-radius': ['match', ['get', 'kind'], 'point', 3.5, 6.5],
          'circle-color': ['match', ['get', 'kind'], 'start', '#0c9b66', 'trigger', '#e68817', 'upgrade', '#e73945', 'end', '#2664e8', '#167ba6'],
          'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5,
        } },
    ],
  }
}

function addArrows(instance: maplibre.Map) {
  const arrow = document.createElement('canvas')
  arrow.width = 22
  arrow.height = 18
  const ctx = arrow.getContext('2d')
  if (!ctx) return
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.strokeStyle = '#115475'
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.moveTo(7, 4)
  ctx.lineTo(15, 9)
  ctx.lineTo(7, 14)
  ctx.stroke()
  ctx.lineWidth = 2.5
  ctx.strokeStyle = 'white'
  ctx.stroke()
  instance.addImage('alarm-track-arrow', ctx.getImageData(0, 0, 22, 18))
  instance.addLayer({
    id: 'track-direction', type: 'symbol', source: 'track', filter: ['==', ['get', 'kind'], 'segment'],
    layout: { 'symbol-placement': 'line-center', 'icon-image': 'alarm-track-arrow', 'icon-keep-upright': false, 'icon-rotation-alignment': 'map' },
  }, 'track-points')
}

function focusTrajectory() {
  if (!map) return
  const bounds = new maplibre.LngLatBounds(props.alarm.coordinates, props.alarm.coordinates)
  props.samples.forEach(sample => bounds.extend(sample.coordinates))
  props.alarm.riskHistory?.forEach(change => bounds.extend(change.coordinates))
  props.alarm.ruleContext?.rules.filter(rule => rule.kind !== 'fence').forEach(rule => rule.coordinates.forEach(point => bounds.extend(point)))
  if (bounds.getNorth() === bounds.getSouth() && bounds.getEast() === bounds.getWest()) {
    map.jumpTo({ center: position(), zoom: 16.5 })
    return
  }
  map.fitBounds(bounds, { padding: 60, maxZoom: 17.2, duration: 0 })
}

function locatePoint() {
  map?.easeTo({ center: position(), zoom: Math.max(map.getZoom(), 16), duration: 300 })
}

function syncMap() {
  if (!map || !ready.value) return
  const visibility = (on: boolean) => on ? 'visible' : 'none'
  map.setLayoutProperty('street', 'visibility', visibility(basemap.value === 'street'))
  map.setLayoutProperty('satellite', 'visibility', visibility(basemap.value === 'satellite'))
  for (const id of ['zone-fill', 'zone-outline']) map.setLayoutProperty(id, 'visibility', visibility(layers.zones))
  for (const layer of planLayers) map.setLayoutProperty(layer.id, 'visibility', visibility(layers.route))
  for (const id of ['track-line', 'track-direction', 'track-points']) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visibility(layers.route))
  }
  if (markerButton) {
    markerButton.hidden = !layers.target
    markerButton.dataset.risk = props.alarm.severity ?? '轨迹'
  }
  marker?.setLngLat(position())
}

onMounted(() => {
  if (!host.value) return
  try {
    maplibre.setWorkerUrl(mapWorkerUrl)
    const instance = new maplibre.Map({
      container: host.value, style: displayStyle(), center: AIRPORT_CENTER, zoom: 15.3,
      maxZoom: 19, maxPitch: 0, dragRotate: false, pitchWithRotate: false, attributionControl: { compact: true },
    })
    map = instance
    instance.addControl(new maplibre.ScaleControl({ unit: 'metric' }), 'bottom-right')
    instance.on('error', () => { mapMessage.value = '在线底图加载受限，可尝试切换底图。' })
    instance.once('load', () => {
      addArrows(instance)
      markerButton = document.createElement('button')
      markerButton.type = 'button'
      markerButton.className = 'alarm-location-marker'
      markerButton.setAttribute('aria-label', `查看${props.alarm.type}目标位置`)
      markerButton.innerHTML = alarmTypeSvg(props.alarm.type)
      markerButton.addEventListener('click', () => emit('point', props.index))
      marker = new maplibre.Marker({ element: markerButton }).setLngLat(position()).addTo(instance)
      instance.on('click', 'track-points', event => {
        const index = Number(event.features?.[0]?.properties.index)
        if (Number.isInteger(index) && index >= 0) emit('point', index)
      })
      instance.on('mouseenter', 'track-points', () => { instance.getCanvas().style.cursor = 'pointer' })
      instance.on('mouseleave', 'track-points', () => { instance.getCanvas().style.cursor = '' })
      ready.value = true
      updateTrack()
      syncMap()
      focusTrajectory()
    })
    resize = new ResizeObserver(() => instance.resize())
    resize.observe(host.value)
  } catch {
    mapMessage.value = '地图无法初始化，请检查浏览器的 WebGL 支持。'
  }
})

function updateTrack() {
  const source = map?.getSource<GeoJSONSource>('track')
  if (ready.value && source) void source.setData(trackData()).catch(() => {
    if (map) mapMessage.value = '轨迹图层更新失败。'
  })
}

watch(() => [props.samples, props.alarm.riskHistory], updateTrack)
watch(basemap, () => { mapMessage.value = ''; syncMap() })
watch([layers, () => props.index, () => props.alarm.coordinates, () => props.alarm.severity], syncMap)
onBeforeUnmount(() => {
  resize?.disconnect()
  marker?.remove()
  const instance = map
  map = undefined
  instance?.remove()
})
</script>

<template>
  <div class="alarm-detail-map" aria-label="保山机场告警轨迹地图">
    <div ref="host" class="alarm-detail-map-canvas" />
    <div class="alarm-map-modes" role="group" aria-label="地图底图">
      <button type="button" :aria-pressed="basemap === 'street'" @click="basemap = 'street'">平面地图</button>
      <button type="button" :aria-pressed="basemap === 'satellite'" @click="basemap = 'satellite'">卫星地图</button>
    </div>
    <div class="alarm-map-tools" role="group" aria-label="地图操作">
      <button type="button" title="放大" aria-label="放大" :disabled="!ready" @click="map?.zoomIn()"><Plus :size="17" /></button>
      <button type="button" title="缩小" aria-label="缩小" :disabled="!ready" @click="map?.zoomOut()"><Minus :size="17" /></button>
      <button type="button" title="定位目标" aria-label="定位目标" :disabled="!ready" @click="locatePoint"><Crosshair :size="17" /></button>
      <button type="button" title="恢复默认视角" aria-label="恢复默认视角" :disabled="!ready" @click="focusTrajectory"><RotateCcw :size="16" /></button>
      <button type="button" title="地图图层" aria-label="地图图层" :aria-expanded="showLayers" @click="showLayers = !showLayers"><Layers3 :size="17" /></button>
    </div>
    <div v-if="showLayers" class="alarm-map-layer-picker">
      <label><input v-model="layers.zones" type="checkbox" /> 管制区域</label>
      <label><input v-model="layers.target" type="checkbox" /> 目标位置</label>
      <label><input v-model="layers.route" type="checkbox" /> 移动轨迹</label>
    </div>
    <p v-if="mapMessage || !ready" class="alarm-map-message" role="status">{{ mapMessage || '正在加载地图…' }}</p>
    <ul class="alarm-map-key" aria-label="地图图例">
      <li style="--key: #0c9b66">起点</li><li v-if="alarm.severity" style="--key: #e68817">触发点</li>
      <li v-if="alarm.severity" style="--key: #e73945">风险升级点</li><li style="--key: #2664e8">终点</li>
      <li style="--key: #19c6ee">移动方向</li>
    </ul>
  </div>
</template>

<style scoped>
.alarm-detail-map { position: relative; min-width: 0; min-height: 0; overflow: hidden; background: #dde5ea; }
.alarm-detail-map-canvas { position: absolute; inset: 0; }
.alarm-map-modes, .alarm-map-tools, .alarm-map-layer-picker, .alarm-map-key, .alarm-map-message {
  position: absolute; z-index: 1; border: 1px solid #d8dee6; border-radius: 5px; background: #fff;
}
.alarm-map-modes { top: 12px; left: 12px; display: flex; padding: 3px; }
.alarm-map-modes button, .alarm-map-tools button { border: 0; background: transparent; color: #384358; cursor: pointer; }
.alarm-map-modes button { padding: 6px 9px; border-radius: 3px; font-size: 13px; }
.alarm-map-modes button[aria-pressed='true'] { background: #e9f0ff; color: #235cf4; font-weight: 600; }
.alarm-map-tools { display: grid; top: 12px; right: 12px; }
.alarm-map-tools button { display: grid; place-items: center; width: 33px; height: 32px; }
.alarm-map-tools button + button { border-top: 1px solid #e4e7ed; }
.alarm-map-tools button:hover, .alarm-map-tools button[aria-expanded='true'] { background: #f0f4ff; color: #235cf4; }
.alarm-map-tools button:disabled { opacity: .45; cursor: default; }
.alarm-map-layer-picker { top: 12px; right: 52px; display: grid; gap: 7px; padding: 9px 11px; font-size: 13px; }
.alarm-map-layer-picker label { display: flex; align-items: center; white-space: nowrap; }
.alarm-map-key { bottom: 25px; left: 12px; display: flex; flex-wrap: wrap; gap: 3px 9px; max-width: calc(100% - 24px); margin: 0; padding: 6px 8px; list-style: none; font-size: 11px; }
.alarm-map-key li { display: flex; align-items: center; gap: 4px; }
.alarm-map-key li::before { width: 7px; height: 7px; border-radius: 50%; background: var(--key); content: ''; }
.alarm-map-message { top: 58px; left: 12px; margin: 0; max-width: calc(100% - 69px); padding: 5px 8px; color: #4d596b; font-size: 12px; }
.alarm-detail-map :deep(.alarm-location-marker) { display: grid; place-items: center; width: 35px; height: 35px; padding: 5px; border: 2px solid white; border-radius: 50%; color: white; background: #9e5307; box-shadow: 0 2px 5px #0006; cursor: pointer; }
.alarm-detail-map :deep(.alarm-location-marker[data-risk='严重']) { background: #bd2733; }
.alarm-detail-map :deep(.alarm-location-marker[data-risk='轨迹']) { background: #1766fa; }
.alarm-detail-map :deep(.alarm-location-marker[hidden]) { display: none; }
.alarm-detail-map :deep(.alarm-location-marker svg) { width: 100%; height: 100%; fill: none; stroke: currentColor; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
</style>
