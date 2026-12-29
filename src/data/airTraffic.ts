// 低空屏的独立模拟航迹。坐标沿用分区模型的跑道局部米制坐标，不写入告警档案。
export const flightColors = { 无人机: '#4ceaff', 鸟群: '#76ffab' }
export const flights = [
  { zone: 'A', type: '无人机', x: 1850, y: -660, rx: 570, ry: 155, period: 310, phase: 0.7 },
  { zone: 'A', type: '鸟群', x: -1820, y: 790, rx: 530, ry: 130, period: -295, phase: 3.9 },
  { zone: 'B', type: '无人机', x: -2120, y: -1430, rx: 770, ry: 315, period: -380, phase: 1.1 },
  { zone: 'B', type: '鸟群', x: 2230, y: 1690, rx: 720, ry: 215, period: 365, phase: 4.6 },
  { zone: 'C', type: '无人机', x: 1860, y: 2740, rx: 555, ry: 280, period: 330, phase: 2.2 },
  { zone: 'C', type: '鸟群', x: -1840, y: -2470, rx: 610, ry: 245, period: -360, phase: 5.5 },
] as const

export function flightSample(flight: typeof flights[number], seconds: number) {
  const t = flight.phase + 2 * Math.PI * seconds / flight.period
  const birds = flight.type === '鸟群'
  return {
    x: flight.x + flight.rx * Math.cos(t),
    y: flight.y + flight.ry * Math.sin(t) + (birds ? 36 * Math.sin(3 * t) : 0),
    height: birds ? 31 + 8 * Math.sin(2 * t) : 54 + 4 * Math.cos(t),
  }
}
