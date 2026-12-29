<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as maplibre from 'maplibre-gl'
import type { GeoJSONSource } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { admissionMapLayers } from '@/data/admissionMapLayers'
import { runwayScreenOffset, SATELLITE_2D_VIEW } from '@/data/airportMapView'
import { airportFences, spatialFeatures, type AirportPoint, type SpatialRule } from '@/data/admissionSpatial'
import { satelliteRasterSource } from '@/data/mapBaseSources'
import { AIRPORT_CENTER } from '@/data/mock'

const PLAN_MAP_VIEW = { ...SATELLITE_2D_VIEW, zoom: 14.3, bearing: 283 }

const props = defineProps<{ rules: readonly SpatialRule[]; drawing?: readonly AirportPoint[]; dashboardOverview?: boolean; fitRules?: boolean }>()
const emit = defineEmits<{ add: [point: AirportPoint]; move: [index: number, point: AirportPoint] }>()
const host = ref<HTMLDivElement>()
const message = ref('')
let map: maplibre.Map | undefined
let resize: ResizeObserver | undefined
const markers: maplibre.Marker[] = []

function updateMap() {
  if (!map?.getSource('plan-space')) return
  void map.getSource<GeoJSONSource>('plan-space')?.setData(spatialFeatures(props.rules))
  if (props.fitRules) {
    const bounds = new maplibre.LngLatBounds()
    for (const rule of props.rules) for (const coordinate of rule.coordinates) bounds.extend(coordinate)
    if (!bounds.isEmpty()) map.fitBounds(bounds, { bearing: map.getBearing(), maxZoom: PLAN_MAP_VIEW.zoom, padding: 24, duration: 0 })
  }
  const points = props.drawing ?? []
  void map.getSource<GeoJSONSource>('drawing')?.setData({ type: 'FeatureCollection', features: points.length > 1
    ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [...points] } }] : [] })
  map.getCanvas().style.cursor = props.drawing ? 'crosshair' : ''
  while (markers.length > points.length) markers.pop()?.remove()
  points.forEach((point, index) => {
    if (markers[index]) { markers[index].setLngLat(point); return }
    const element = document.createElement('button')
    element.type = 'button'
    element.textContent = String(index + 1)
    element.setAttribute('aria-label', '顶点 ' + (index + 1))
    element.style.cssText = 'border:1px solid white;border-radius:50%;width:23px;height:23px;background:#1766ed;color:white;font-size:11px;padding:0'
    element.addEventListener('click', event => event.stopPropagation())
    const marker = new maplibre.Marker({ element, draggable: true }).setLngLat(point).addTo(map!)
    marker.on('dragend', () => emit('move', index, marker.getLngLat().toArray()))
    markers.push(marker)
  })
}

onMounted(() => {
  if (!host.value) return
  try {
    maplibre.setWorkerUrl(workerUrl)
    map = new maplibre.Map({
      container: host.value,
      style: {
        version: 8,
        sources: {
          satellite: satelliteRasterSource,
          perimeter: { type: 'geojson', data: spatialFeatures(airportFences) },
          'plan-space': { type: 'geojson', data: spatialFeatures(props.rules) },
          drawing: { type: 'geojson', data: spatialFeatures([]) },
        },
        layers: [
          { id: 'base', type: 'raster', source: 'satellite' },
          { id: 'airport-outline', type: 'line', source: 'perimeter', paint: { 'line-color': '#f6de7f', 'line-width': 1.2, 'line-dasharray': [3, 2] } },
          ...admissionMapLayers('plan-space'),
          { id: 'drawing-line', type: 'line', source: 'drawing', paint: { 'line-color': '#fff', 'line-width': 2, 'line-dasharray': [3, 2] } },
        ],
      },
      ...(props.dashboardOverview ? PLAN_MAP_VIEW : { center: AIRPORT_CENTER, zoom: 14.7 }),
      // 为全屏低缩放视图留出浏览范围。绘制范围仍由空间规则校验。
      maxBounds: props.dashboardOverview ? [[99.00, 24.90], [99.34, 25.21]] : [[99.10, 25], [99.23, 25.11]],
      attributionControl: { compact: true },
    })
    if (props.dashboardOverview) {
      map.easeTo({ ...PLAN_MAP_VIEW, offset: runwayScreenOffset(host.value.clientHeight, '2d'), duration: 0 })
    }
    map.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-right')
    map.on('load', updateMap)
    map.on('click', event => { if (props.drawing) emit('add', event.lngLat.toArray()) })
    resize = new ResizeObserver(() => map?.resize())
    resize.observe(host.value)
  } catch { message.value = '地图初始化失败，请检查 WebGL 支持。' }
})
watch([() => props.rules, () => props.drawing], updateMap, { deep: true })
onBeforeUnmount(() => { resize?.disconnect(); markers.forEach(marker => marker.remove()); map?.remove() })
</script>

<template>
  <div class="plan-map">
    <div ref="host" class="plan-map-host" aria-label="机场空间规则地图" />
    <p v-if="message" role="alert">{{ message }}</p>
  </div>
</template>

<style scoped>
.plan-map { position: relative; min-height: var(--plan-map-min-height, 330px); height: 100%; overflow: hidden; border-radius: 6px; background: #173554; }
.plan-map-host { position: absolute; inset: 0; }
.plan-map p { position: absolute; inset: 12px auto auto 12px; padding: 6px 10px; background: white; border-radius: 4px; }
</style>
