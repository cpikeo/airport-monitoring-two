import assert from 'node:assert/strict'
import test from 'node:test'
import { LngLat, MercatorCoordinate } from 'maplibre-gl'
import { vicinityModel, vicinityPoint } from '../src/data/airportVicinity.ts'

const point = (x, y) => LngLat.convert(vicinityPoint(x, y))

function checkDistance(a, b, expected, tolerance = 0.001) {
  const actual = a.distanceTo(b)
  assert.ok(Math.abs(actual - expected) < tolerance, `目标 ${expected} m，测得 ${actual} m`)
}

test('中线两侧分界、跑道长度和 A 区两端延伸距离', () => {
  const [a, b, c] = vicinityModel
  checkDistance(point(-1200, 0), point(1200, 0), 2400)
  for (const side of [-1, 1]) {
    for (const [x, , outer] of a.sections) checkDistance(point(x, 0), point(x, side * outer), 1000)
    for (const [x, inner, outer] of c.sections) {
      checkDistance(point(x, 0), point(x, side * inner), 2000)
      if (Math.abs(x) <= 1200) checkDistance(point(x, 0), point(x, side * outer), 3350)
    }
    const end = side < 0 ? a.sections[0][0] : a.sections.at(-1)[0]
    assert.ok(b.sections.some(([x, inner]) => x === end && inner === 0))
    checkDistance(point(side * 1200, 0), point(end, 0), 2000)
  }
})

test('B、C 外弧均以对应入口为圆心，地图投影后弦中点误差小于 4 cm', () => {
  for (const end of [-1, 1]) {
    const center = point(end * 1200, 0)
    for (const side of [-1, 1]) {
      for (const zone of vicinityModel.slice(1)) {
        const arc = zone.sections.filter(([x]) => end * x >= (zone.id === 'B' ? 3201 : 1200))
        assert.ok(arc.length > 1)
        let previous
        for (const [x, , outer] of arc) {
          const p = point(x, side * outer)
          checkDistance(center, p, 3350)
          const current = MercatorCoordinate.fromLngLat(p)
          if (previous) {
            const mid = new MercatorCoordinate((previous.x + current.x) / 2, (previous.y + current.y) / 2)
            checkDistance(center, mid.toLngLat(), 3350, 0.04)
          }
          previous = current
        }
      }
    }
  }
})
