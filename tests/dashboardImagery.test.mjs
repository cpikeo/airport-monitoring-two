import test from 'node:test'
import assert from 'node:assert/strict'
import { dashboardImagery, loadDashboardTile } from '../src/data/dashboardImagery.ts'
import { satelliteRasterSource } from '../src/data/mapBaseSources.ts'

const request = { url: dashboardImagery.tiles[0] }

test('大屏提高影像采样精度，后台继续使用原瓦片尺寸', () => {
  assert.equal(satelliteRasterSource.tileSize, 256)
  assert.equal(dashboardImagery.maxzoom, 18)
  const zoom = (view, source) => Math.round(view + Math.log2(512 / source.tileSize))
  for (const view of [13.45, 15.4]) {
    assert.equal(zoom(view, dashboardImagery), zoom(view, satelliteRasterSource) + 1)
  }
})

test('卫星瓦片短暂失败后重试，保留原请求地址和缓存信息', async t => {
  const fetchTile = t.mock.method(globalThis, 'fetch', async () => new Response('tile', {
    headers: { 'Cache-Control': 'max-age=3600' },
  }))
  fetchTile.mock.mockImplementationOnce(async () => new Response(null, { status: 503 }))
  const tile = await loadDashboardTile(request, new AbortController())
  assert.equal(fetchTile.mock.callCount(), 2)
  assert.equal(fetchTile.mock.calls[1].arguments[0], satelliteRasterSource.tiles[0])
  assert.equal(tile.cacheControl, 'max-age=3600')
  assert.equal(new TextDecoder().decode(tile.data), 'tile')
})

test('已取消的请求和不存在的瓦片不重复加载', async t => {
  const fetchTile = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }))
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(loadDashboardTile(request, controller), { name: 'AbortError' })
  assert.equal(fetchTile.mock.callCount(), 0)
  await assert.rejects(loadDashboardTile(request, new AbortController()), { status: 404 })
  assert.equal(fetchTile.mock.callCount(), 1)
})
