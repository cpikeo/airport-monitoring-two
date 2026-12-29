import { MercatorCoordinate, type CustomLayerInterface, type Map as MapLibreMap } from 'maplibre-gl'
import { createAirOverlay } from './airOverlay.ts'
import { verticalScale, airportElevation, bWidth, referenceHeight, runwayAngle, runwayCenter, vicinityModel, vicinityPoint, type Section, type VicinityId } from '../data/airportVicinity.ts'

type Zone = typeof vicinityModel[number]
type Visibility = Record<VicinityId, boolean>
type Vertex = [number, number, number]
type Ground = (x: number, y: number) => number | null

function densify(sections: Section[]) {
  const result = [sections[0]]
  for (let i = 1; i < sections.length; i++) {
    const a = sections[i - 1], b = sections[i]
    const steps = Math.ceil(Math.max(...b.map((v, k) => Math.abs(v - a[k]))) / 150)
    for (let j = 1; j < steps; j++) {
      result.push(a.map((v, k) => v + (b[k] - v) * j / steps) as Section)
    }
    result.push(b)
  }
  return result
}

// 各区只画露出的台阶立面。隐藏相邻区时，该侧立面自动延伸至基准面。
function mesh(zone: Zone, visible: Visibility, ground: Ground, bufferVisible: boolean) {
  const sections = densify(zone.sections)
  const [aZone, bZone, cZone] = vicinityModel
  const faces: number[] = []
  const edges: [Vertex, Vertex][] = []
  // 顶点依次保存局部坐标、面类型、沿墙距离、立面明暗和相对高度。
  function quad(a: Vertex, b: Vertex, c: Vertex, d: Vertex, kind: number, length = 0, light = 1) {
    faces.push(...a, kind, 0, light, 0, ...b, kind, length, light, 0, ...c, kind, length, light, 1,
      ...a, kind, 0, light, 0, ...c, kind, length, light, 1, ...d, kind, 0, light, 1)
  }
  function vertex(x: number, y: number, level?: Zone): Vertex {
    return [x, y, level ? referenceHeight(level, ground(x, y)) : 0]
  }
  function wall(a: Vertex, b: Vertex, adjacent?: Zone) {
    const dx = b[0] - a[0], dy = b[1] - a[1]
    const length = Math.hypot(dx, dy)
    // 两个半区在跑道轴上拼接，此处没有围墙。
    if (length < 0.001 || (a[1] === 0 && b[1] === 0)) return
    const lower = adjacent && visible[adjacent.id] ? adjacent : undefined
    if (lower && lower.height > zone.height) return
    const baseA = vertex(a[0], a[1], lower)
    const baseB = vertex(b[0], b[1], lower)
    const light = 0.86 + 0.14 * (dx * 0.78 - dy * 0.62) / length
    quad(baseA, baseB, b, a, 1, length, light)
    edges.push([a, b])
  }
  for (const side of [-1, 1]) {
    const rows = sections.map(([x, low, high]) =>
      Array.from({ length: 11 }, (_, j) => vertex(x, side * (low + (high - low) * j / 10), zone)))
    for (let i = 1; i < rows.length; i++) {
      const prev = rows[i - 1], next = rows[i]
      if (prev[0][0] !== next[0][0]) {
        for (let j = 1; j < next.length; j++) {
          quad(prev[j - 1], prev[j], next[j], next[j - 1], 0)
        }
        if (bufferVisible && zone.id === 'A' && prev[0][1] && next[0][1]) {
          const [x1, y1] = prev[0], [x2, y2] = next[0]
          quad([x1, 0, 0], [x1, y1, 0], [x2, y2, 0], [x2, 0, 0], 3)
        }
      }
      // 局部 Y 轴指向跑道右侧，两半区的三角形绕序相反。
      const [left, right] = side < 0 ? [prev, next] : [next, prev]
      wall(left[0], right[0], zone.id === 'A' ? undefined : zone.id === 'B' ? aZone : bZone)
      const atC = Math.abs(left[10][1]) >= bWidth && Math.abs(right[10][1]) >= bWidth
      wall(right[10], left[10], zone.id === 'A' ? bZone : zone.id === 'B' && atC ? cZone : undefined)
    }
    if (zone.id === 'A') {
      const [start, end] = side < 0 ? [rows[0], rows[rows.length - 1]] : [rows[rows.length - 1], rows[0]]
      for (let j = 1; j < start.length; j++) {
        wall(start[j], start[j - 1], bZone)
        wall(end[j - 1], end[j], bZone)
      }
    }
  }
  return { faces, edges }
}

const origin = MercatorCoordinate.fromLngLat(runwayCenter)
const unit = origin.meterInMercatorCoordinateUnits()
const sin = Math.sin(runwayAngle), cos = Math.cos(runwayAngle)

// 逐点投影，保留墨卡托比例随纬度的变化。转回着色器使用的跑道局部坐标系。
function projectPoint(x: number, y: number) {
  const lngLat = vicinityPoint(x, y)
  const point = MercatorCoordinate.fromLngLat(lngLat)
  const dx = (point.x - origin.x) / unit, dy = (point.y - origin.y) / unit
  return { lngLat, along: dx * sin - dy * cos, across: dx * cos + dy * sin }
}

// 先以双精度转换到跑道局部坐标，再交给 GPU，避免高缩放下经纬度精度损失。
function localMatrix(m: ArrayLike<number>, elevation: number) {
  const result = new Float32Array(16)
  for (let i = 0; i < 4; i++) {
    result[i] = (m[i] * sin - m[i + 4] * cos) * unit
    result[i + 4] = (m[i] * cos + m[i + 4] * sin) * unit
    result[i + 8] = m[i + 8] * unit * verticalScale
    result[i + 12] = m[i] * origin.x + m[i + 4] * origin.y + m[i + 8] * unit * elevation + m[i + 12]
  }
  return result
}

function createProgram(gl: WebGL2RenderingContext) {
  const program = gl.createProgram()!
  function attach(type: number, code: string) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, code)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  attach(gl.VERTEX_SHADER, `#version 300 es
    layout(location=0) in vec4 vertex;
    layout(location=1) in vec3 wall;
    uniform mat4 matrix;
    uniform vec2 viewport;
    out vec4 v;
    out vec3 surface;
    void main() {
      v = vertex;
      surface = wall;
      gl_Position = matrix * vec4(vertex.xyz, 1.0);
      // WebGL 原生线宽常被限制为 1px。将端点投影后展开成 3px 宽的带状轮廓。
      if (vertex.w == 2.0) {
        vec4 end = matrix * vec4(wall, 1.0);
        vec2 delta = (end.xy / end.w - gl_Position.xy / gl_Position.w) * viewport;
        vec2 tangent = delta / max(length(delta), 0.00001);
        vec2 normal = vec2(-tangent.y, tangent.x);
        int corner = gl_VertexID % 6;
        bool atEnd = corner == 1 || corner == 2 || corner == 4;
        float side = corner == 0 || corner == 1 || corner == 3 ? -1.0 : 1.0;
        if (atEnd) gl_Position = end;
        // 两端略作延伸，防止弧线和折角相接处产生缝隙。
        vec2 offset = normal * side * 2.0 + tangent * (atEnd ? 1.0 : -1.0);
        gl_Position.xy += offset * 2.0 / viewport * gl_Position.w;
        v.x = side * 2.0;
      }
      // 在保持投影位置和层间遮挡关系的同时，让参考体的底边越过起伏的地形深度。
      // 加宽后的近侧边沿略向前偏置，避免被自身倾斜的顶面裁掉半条线。
      gl_Position.z -= (0.025 + (vertex.w == 2.0 ? 0.00015 : 0.0)) * gl_Position.w;
    }`)
  attach(gl.FRAGMENT_SHADER, `#version 300 es
    precision highp float;
    in vec4 v;
    in vec3 surface;
    uniform vec3 color;
    out vec4 pixel;
    float stripe(float coord) {
      float width = max(fwidth(coord), 0.0001);
      return 1.0 - smoothstep(0.0, width, abs(fract(coord + 0.5) - 0.5));
    }
    void main() {
      vec3 rgb;
      float alpha;
      if (v.w < 0.5) {
        float grid = max(stripe(v.x / 300.0), stripe(v.y / 300.0));
        float light = clamp(0.5 - v.x / 12000.0 + v.y / 10500.0, 0.0, 1.0);
        rgb = mix(color, vec3(1.0), 0.05 + 0.28 * light) * (1.0 - 0.09 * grid);
        alpha = 0.20;
      } else if (v.w < 1.5) {
        if (!gl_FrontFacing) discard;
        float rib = 1.0 - smoothstep(0.0, max(fwidth(surface.x), 0.01), surface.x);
        rgb = color * surface.y * (0.65 + 0.34 * surface.z) + 0.15 * rib;
        alpha = 0.65;
      } else if (v.w < 2.5) {
        rgb = mix(color, vec3(1.0), 0.68);
        alpha = 1.0 - smoothstep(1.0, 2.0, abs(v.x));
      } else {
        // 过渡面用浅灰底和细竖纹表示，跑道中心保留卫星影像。
        rgb = vec3(0.78, 0.86, 0.91);
        alpha = smoothstep(65.0, 130.0, abs(v.y)) * (0.27 + 0.22 * stripe(v.x / 95.0));
      }
      pixel = vec4(rgb * alpha, alpha);
    }`)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const message = gl.getProgramInfoLog(program)
    gl.deleteProgram(program)
    throw new Error('分级管控图层着色器初始化失败 ' + message)
  }
  return program
}

export function createVicinityLayer(map: MapLibreMap, visible: Visibility, traffic: Record<'无人机' | '鸟群', boolean>, showBuffer: () => boolean): CustomLayerInterface {
  let overlay: ReturnType<typeof createAirOverlay>
  const zones = vicinityModel.map(zone => {
    const rgb = zone.color.slice(1).match(/../g)!.map(hex => parseInt(hex, 16) / 255)
    return { ...zone, start: 0, triangles: 0, outlineVertices: 0, rgb }
  })
  let program: WebGLProgram
  let buffer: WebGLBuffer | null, vao: WebGLVertexArrayObject | null
  let matrix: WebGLUniformLocation | null, color: WebGLUniformLocation | null
  let viewport: WebGLUniformLocation | null
  let lastState = ''
  let sampleTimer: number | undefined
  function invalidateTerrain(event: { sourceId?: string }) {
    if (event.sourceId !== 'terrain-dem') return
    window.clearTimeout(sampleTimer)
    sampleTimer = window.setTimeout(() => {
      lastState = ''
      map.triggerRepaint()
    }, 500)
  }

  // 仅切换分区、改变高度模式或收到新高程瓦片时重建，旋转缩放不重复采样。
  function upload(gl: WebGL2RenderingContext, sample: boolean) {
    const cache = new Map<string, ReturnType<typeof projectPoint> & { ground: number | null }>()
    function projected(x: number, y: number) {
      const key = x + ',' + y
      let value = cache.get(key)
      if (!value) {
        const point = projectPoint(x, y)
        value = { ...point, ground: sample ? map.queryTerrainElevation(point.lngLat) : null }
        cache.set(key, value)
      }
      return value
    }
    const ground: Ground = (x, y) => projected(x, y).ground
    const data: number[] = []
    for (const zone of zones) {
      if (!visible[zone.id]) continue
      const { faces, edges } = mesh(zone, visible, ground, showBuffer())
      zone.start = data.length / 7
      for (let i = 0; i < faces.length; i += 7) {
        const { along, across } = projected(faces[i], faces[i + 1])
        data.push(along, across, faces[i + 2], faces[i + 3], faces[i + 4], faces[i + 5], faces[i + 6])
      }
      zone.triangles = faces.length / 7
      // 每条轮廓由两个三角形构成，复用立面属性存放另一端坐标。
      for (const [a, b] of edges) {
        const start = projected(a[0], a[1]), end = projected(b[0], b[1])
        for (let i = 0; i < 6; i++) {
          data.push(start.along, start.across, a[2], 2, end.along, end.across, b[2])
        }
      }
      zone.outlineVertices = edges.length * 6
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW)
  }

  return {
    id: 'airport-vicinity', type: 'custom', renderingMode: '3d',
    onAdd(_map, gl) {
      program = createProgram(gl)
      matrix = gl.getUniformLocation(program, 'matrix')
      viewport = gl.getUniformLocation(program, 'viewport')
      color = gl.getUniformLocation(program, 'color')
      vao = gl.createVertexArray()
      gl.bindVertexArray(vao)
      buffer = gl.createBuffer()
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.enableVertexAttribArray(0)
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 28, 0)
      gl.enableVertexAttribArray(1)
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 16)
      gl.bindVertexArray(null)
      lastState = ''
      overlay = createAirOverlay(map, projectPoint, visible, traffic)
      map.on('sourcedata', invalidateTerrain)
    },
    render(gl, { defaultProjectionData }) {
      // 仅放大参考体自身的竖向尺寸，标高基准、底图、告警和标注数值均不放大。
      const datum = map.queryTerrainElevation(runwayCenter) ? airportElevation : 0
      const m = localMatrix(defaultProjectionData.mainMatrix, datum)
      gl.useProgram(program)
      gl.bindVertexArray(vao)
      const sample = datum !== 0
      const state = [visible.A, visible.B, visible.C, sample, showBuffer()].join()
      const changed = state !== lastState
      if (changed) {
        upload(gl, sample)
        lastState = state
      }
      gl.uniformMatrix4fv(matrix, false, m)
      gl.uniform2f(viewport, map.getContainer().clientWidth, map.getContainer().clientHeight)
      gl.disable(gl.CULL_FACE)
      // 利用 MapLibre 分配的三维深度区间先写入最近面，避免不同高度的半透明面叠色。
      gl.enable(gl.DEPTH_TEST)
      gl.depthFunc(gl.LEQUAL)
      gl.depthMask(true)
      gl.colorMask(false, false, false, false)
      for (const zone of zones) {
        if (visible[zone.id]) gl.drawArrays(gl.TRIANGLES, zone.start, zone.triangles)
      }
      gl.colorMask(true, true, true, true)
      gl.depthMask(false)
      for (const zone of zones) {
        if (!visible[zone.id]) continue
        gl.uniform3fv(color, zone.rgb)
        gl.drawArrays(gl.TRIANGLES, zone.start, zone.triangles)
      }
      for (const zone of zones) {
        if (!visible[zone.id]) continue
        gl.uniform3fv(color, zone.rgb)
        gl.drawArrays(gl.TRIANGLES, zone.start + zone.triangles, zone.outlineVertices)
      }
      gl.depthMask(true)
      gl.bindVertexArray(null)
      overlay.render(m, sample, changed)
    },
    onRemove(_map, gl) {
      overlay.remove()
      window.clearTimeout(sampleTimer)
      map.off('sourcedata', invalidateTerrain)
      gl.deleteVertexArray(vao)
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    },
  }
}
