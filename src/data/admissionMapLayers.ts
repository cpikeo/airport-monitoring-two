import type { LayerSpecification } from 'maplibre-gl'

export function admissionMapLayers(source: string): LayerSpecification[] {
  return [
    { id: source + '-corridor', type: 'fill', source, filter: ['==', ['get', 'kind'], 'corridor'],
      paint: { 'fill-color': '#42a4ff', 'fill-opacity': .26 } },
    { id: source + '-areas', type: 'fill', source, filter: ['in', ['get', 'kind'], ['literal', ['polygon', 'fence']]],
      paint: { 'fill-color': ['match', ['get', 'kind'], 'fence', '#ed3434', '#f89b27'], 'fill-opacity': .27 } },
    { id: source + '-lines', type: 'line', source, filter: ['in', ['get', 'kind'], ['literal', ['polygon', 'fence', 'route']]],
      paint: { 'line-color': ['match', ['get', 'kind'], 'route', '#43aaff', 'fence', '#ff4e56', '#ffa544'], 'line-width': 3 } },
  ]
}
