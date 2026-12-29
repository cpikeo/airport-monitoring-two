import { satelliteRasterSource } from './mapBaseSources.ts'

export const imageryProtocol = 'dashboard-satellite'
const prefix = imageryProtocol + '://'

export const dashboardImagery = {
  ...satelliteRasterSource,
  // 原图为 256px。缩小逻辑瓦片尺寸，在默认视角优先采样更细一级的影像。
  tileSize: 160,
  // 保山机场在第 19 级返回 HTTP 200 的无数据占位图，继续放大时复用第 18 级影像。
  maxzoom: 18,
  tiles: satelliteRasterSource.tiles?.map(url => prefix + url),
}

// 在 MapLibre 创建纹理前重试，保留其请求队列、视角切换取消和缓存过期机制。
export async function loadDashboardTile({ url }: { url: string }, { signal }: AbortController) {
  const tileUrl = url.slice(prefix.length)
  for (let attempt = 0; ; attempt++) {
    try {
      signal.throwIfAborted()
      const requestSignal = AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(12000)]) : signal
      const response = await fetch(tileUrl, { signal: requestSignal })
      if (!response.ok) {
        throw Object.assign(new Error(`卫星影像请求失败 HTTP ${response.status}`), { status: response.status })
      }
      return {
        data: await response.arrayBuffer(),
        cacheControl: response.headers.get('Cache-Control'),
        expires: response.headers.get('Expires'),
      }
    } catch (error) {
      const status = (error as { status?: number }).status
      if (signal.aborted || attempt >= 2 || (status && status < 500 && status !== 408)) throw error
      await new Promise(resolve => setTimeout(resolve, 400 * 2 ** attempt))
    }
  }
}
