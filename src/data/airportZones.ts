import type { AlarmZone } from '@/types'

// 各截图指定的连续围界段独立平移，移动段两端由相邻线段自动连接回未移动区域。
export const controlledPerimeter: [number, number][] = [
  [99.1643911, 25.0388735], [99.1641877, 25.0390391], [99.1639984, 25.0393267], [99.1638381, 25.0396085],
  [99.1636976, 25.0397198], [99.1632221, 25.0398289], [99.1634608, 25.0408215], [99.1633285, 25.0409035],
  [99.1631640, 25.0409781], [99.1629704, 25.0410584], [99.1627818, 25.0410962], [99.1625950, 25.0410781],
  [99.1624790, 25.0411014], [99.1624319, 25.0412218], [99.1630060, 25.0437980], [99.1631224, 25.0442186],
  [99.1632947, 25.0442396], [99.1634543, 25.0442077], [99.1635491, 25.0442858], [99.1636641, 25.0446373],
  [99.1637578, 25.0450902], [99.1638275, 25.0455063], [99.1639513, 25.0461474], [99.1640705, 25.0467061],
  [99.1641833, 25.0472384], [99.1645718, 25.0488531], [99.1644861, 25.0489396], [99.1629661, 25.0492578],
  [99.1632604, 25.0505445], [99.1634355, 25.0512724], [99.1635689, 25.0519531], [99.1636255, 25.0524412],
  [99.1637061, 25.0529661], [99.1638749, 25.0536675], [99.1640068, 25.0542792], [99.1641660, 25.0549410],
  [99.1643252, 25.0556027], [99.1644988, 25.0562615], [99.1646870, 25.0569175], [99.1648897, 25.0575705],
  [99.1650539, 25.0581896], [99.1651437, 25.0583104], [99.1673261, 25.0579012], [99.1674033, 25.0579689],
  [99.1677916, 25.0595836], [99.1679798, 25.0602395], [99.1681535, 25.0608984], [99.1682982, 25.0615630],
  [99.1684138, 25.0622335], [99.1684976, 25.0627716], [99.1685960, 25.0633068], [99.1687697, 25.0639656],
  [99.1689260, 25.0644892], [99.1690559, 25.0647129], [99.1693651, 25.0647342], [99.1700968, 25.0646154],
  [99.1709736, 25.0644676], [99.1716890, 25.0644076], [99.1718840, 25.0643964], [99.1719342, 25.0642892],
  [99.1718129, 25.0639112], [99.1716565, 25.0633876], [99.1715118, 25.0627230], [99.1713962, 25.0620525],
  [99.1712805, 25.0613821], [99.1711213, 25.0607203], [99.1709331, 25.0600644], [99.1707450, 25.0594085],
  [99.1705713, 25.0587496], [99.1700492, 25.0565791], [99.1699335, 25.0559086], [99.1698033, 25.0552411],
  [99.1696587, 25.0545764], [99.1695285, 25.0539089], [99.1693983, 25.0532414], [99.1692392, 25.0525796],
  [99.1690800, 25.0519179], [99.1689208, 25.0512561], [99.1687616, 25.0505944], [99.1686169, 25.0499298],
  [99.1684723, 25.0492651], [99.1681921, 25.0481005], [99.1680329, 25.0474387], [99.1678882, 25.0467741],
  [99.1677290, 25.0461124], [99.1676134, 25.0454419], [99.1674832, 25.0447744], [99.1673530, 25.0441068],
  [99.1672257, 25.0435774], [99.1670838, 25.0430509], [99.1669420, 25.0425244], [99.1668001, 25.0419980],
  [99.1666438, 25.0414744], [99.1664874, 25.0409508], [99.1663311, 25.0404272], [99.1661892, 25.0399007],
  [99.1660328, 25.0393771], [99.1659706, 25.0391815], [99.1657452, 25.0391296], [99.1654377, 25.0390524],
  [99.1651158, 25.0389781], [99.1648115, 25.0389142], [99.1644959, 25.0388664], [99.1643911, 25.0388735],
]
// 在保持地理缩放适配的基础上，按默认视角将跑道禁区整体向左平移 1 cm。
export const runwayRestrictedArea: [number, number][] = [
  [99.16410222, 25.04045959],
  [99.16963870, 25.06373227],
  [99.17080145, 25.06350200],
  [99.16526497, 25.04022933],
  [99.16410222, 25.04045959],
]

// 以与地图相同的经纬度边界判定告警，触及边界时也计入该区域。
export function isInsideZone([longitude, latitude]: [number, number], ring: readonly [number, number][]) {
  const epsilon = 1e-10
  let inside = false

  for (let index = 1; index < ring.length; index += 1) {
    const [startLng, startLat] = ring[index - 1]
    const [endLng, endLat] = ring[index]
    const dx = endLng - startLng
    const dy = endLat - startLat
    const cross = (longitude - startLng) * dy - (latitude - startLat) * dx
    const onSegment = Math.abs(cross) <= epsilon * (Math.abs(dx) + Math.abs(dy))
      && longitude >= Math.min(startLng, endLng) - epsilon
      && longitude <= Math.max(startLng, endLng) + epsilon
      && latitude >= Math.min(startLat, endLat) - epsilon
      && latitude <= Math.max(startLat, endLat) + epsilon
    if (onSegment) return true

    if ((startLat > latitude) !== (endLat > latitude)
      && longitude < startLng + dx * (latitude - startLat) / dy) {
      inside = !inside
    }
  }
  return inside
}

export function classifyAlarmZone(coordinates: [number, number]): AlarmZone | undefined {
  if (!isInsideZone(coordinates, controlledPerimeter)) return
  return isInsideZone(coordinates, runwayRestrictedArea) ? '跑道禁区' : '围界区'
}

export function perimeterEntryPoint(inside: [number, number], outside?: [number, number], ring = controlledPerimeter): [number, number] {
  const [lng, lat] = inside
  const lngScale = Math.cos(lat * Math.PI / 180)
  let nearest = ring[0]
  let nearestDistance = Infinity
  let crossing: [number, number] | undefined
  let nearestCrossing = Infinity
  const travelX = (outside?.[0] ?? lng) - lng
  const travelY = (outside?.[1] ?? lat) - lat

  for (let index = 1; index < ring.length; index += 1) {
    const [startLng, startLat] = ring[index - 1]
    const [endLng, endLat] = ring[index]
    const dx = endLng - startLng
    const dy = endLat - startLat
    const ax = startLng - lng
    const ay = startLat - lat
    const denominator = (dx * lngScale) ** 2 + dy ** 2
    if (denominator === 0) continue

    const projection = Math.max(0, Math.min(1, -(ax * dx * lngScale ** 2 + ay * dy) / denominator))
    const distance = ((ax + projection * dx) * lngScale) ** 2 + (ay + projection * dy) ** 2
    if (distance < nearestDistance) {
      nearestDistance = distance
      nearest = [startLng + projection * dx, startLat + projection * dy]
    }

    const determinant = travelX * dy - travelY * dx
    if (!outside || Math.abs(determinant) < 1e-15) continue
    const alongTravel = (ax * dy - ay * dx) / determinant
    const alongEdge = (ax * travelY - ay * travelX) / determinant
    if (alongTravel < 0 || alongTravel > 1 || alongTravel >= nearestCrossing || alongEdge < 0 || alongEdge > 1) continue
    nearestCrossing = alongTravel
    crossing = [startLng + alongEdge * dx, startLat + alongEdge * dy]
  }

  return crossing ?? nearest
}

// 参考截图中，航站区通道与围界线相交的位置。
export const authorizedEntryPoint = perimeterEntryPoint([99.1637724, 25.0532489])

