import { airportFences, type AirportPoint, type SpatialRule } from './admissionSpatial'
import { badgeLocalDay } from '@/services/badgeAuthorization'
import type { AdmissionPlan, PlanDraft, PlanTime } from '@/services/admissionPlans'

const runway = airportFences.find(rule => rule.id === 'runway')!
const dayMs = 86_400_000
const author = '示例配置'

function route(id: string, name: string, coordinates: AirportPoint[], buffer: number): SpatialRule {
  return { id, name, kind: 'route', coordinates, buffer, confirmSeconds: 8, severity: '一般' }
}

function area(id: string, name: string, corners: AirportPoint[]): SpatialRule {
  return { id, name, kind: 'polygon', coordinates: [...corners, corners[0]], severity: '一般' }
}

export function exampleAdmissionPlans(now: number): AdmissionPlan[] {
  const recurring = (dailyStart: string, dailyEnd: string): PlanTime => ({ scheme: 'recurring', dailyStart, dailyEnd })
  const dated = (fromDays: number, toDays: number, dailyStart: string, dailyEnd: string): PlanTime => ({
    scheme: 'dated', startDate: badgeLocalDay(now + fromDays * dayMs), endDate: badgeLocalDay(now + toDays * dayMs), dailyStart, dailyEnd,
  })
  const examples: Array<Pick<PlanDraft, 'name' | 'category' | 'purpose' | 'time' | 'rules'> & { status: AdmissionPlan['status'] }> = [
    {
      name: '场务日间巡检方案', category: '人员', purpose: '日间场务巡检', status: '已发布', time: recurring('08:00', '18:00'),
      rules: [runway, route('example-patrol-route', '西侧巡检路线', [[99.1642, 25.0500], [99.1645, 25.0514], [99.1648, 25.0528]], 18)],
    },
    {
      name: '消防保障车辆方案', category: '车辆', purpose: '值班保障车辆通行', status: '已发布', time: recurring('00:00', '24:00'),
      rules: [runway, route('example-fire-route', '西侧保障通道', [[99.1645, 25.0516], [99.1650, 25.0530], [99.1654, 25.0545]], 28)],
    },
    {
      name: '航站区设备检修方案', category: '通用', purpose: '检修班组及保障车辆进场', status: '已发布', time: dated(1, 7, '09:00', '16:30'),
      rules: [runway, area('example-terminal-area', '检修隔离区', [[99.1645, 25.0538], [99.1651, 25.0537], [99.1653, 25.0544], [99.1647, 25.0545]])],
    },
    {
      name: '安保围界巡查方案', category: '人员', purpose: '围界巡查与交接班', status: '已发布', time: recurring('06:30', '20:30'),
      rules: [runway, route('example-perimeter-route', '北段围界巡查路线', [[99.16777, 25.0586], [99.16815, 25.0600], [99.16858, 25.0617]], 16)],
    },
    {
      name: '机坪保洁与养护方案', category: '通用', purpose: '人员及保洁车辆日常作业', status: '已发布', time: recurring('10:00', '15:00'),
      rules: [runway, area('example-cleaning-area', '养护设备隔离区', [[99.1652, 25.0550], [99.1658, 25.0549], [99.1660, 25.0555], [99.1654, 25.0556]])],
    },
    {
      name: '灯光维护班组方案', category: '人员', purpose: '凌晨灯光系统检修', status: '草稿', time: dated(3, 5, '00:30', '05:30'),
      rules: [runway, route('example-lighting-route', '灯光设备巡检路线', [[99.1641, 25.0504], [99.1644, 25.05165], [99.1647, 25.0527]], 15)],
    },
    {
      name: '工程物资运输方案', category: '车辆', purpose: '专项作业物资运输', status: '草稿', time: dated(5, 14, '08:30', '16:00'),
      rules: [runway, route('example-logistics-route', '物资转运路线', [[99.1647, 25.0510], [99.1651, 25.0522], [99.1655, 25.0534]], 22)],
    },
    {
      name: '应急联动演练方案', category: '通用', purpose: '人员与车辆联合演练', status: '草稿', time: dated(8, 9, '14:00', '16:30'),
      rules: [runway, area('example-exercise-area', '演练设备隔离区', [[99.1655, 25.0562], [99.1661, 25.0561], [99.1663, 25.0568], [99.1657, 25.0569]])],
    },
    {
      name: '飞行区草坪维护方案', category: '人员', purpose: '前期草坪养护', status: '停用', time: dated(-21, -5, '07:00', '11:30'),
      rules: [runway, area('example-turf-area', '养护工具临时隔离区', [[99.1643, 25.0498], [99.1648, 25.0497], [99.1650, 25.0503], [99.1645, 25.0504]])],
    },
    {
      name: '场内车辆实训方案', category: '车辆', purpose: '前期车辆驾驶培训', status: '停用', time: recurring('13:30', '16:30'),
      rules: [runway, route('example-training-route', '训练通行路线', [[99.1650, 25.0522], [99.1653, 25.0533], [99.1657, 25.0546]], 20)],
    },
  ]

  return examples.map(({ status, ...template }, index) => {
    const suffix = String(index + 1).padStart(4, '0')
    const id = 'example-admission-plan-' + suffix
    const updatedAt = now - (index + 1) * dayMs
    const draft = { ...template, note: '示例方案，授予准入前请核实实际作业范围。' }
    return {
      id, code: 'FA-' + suffix, status, createdAt: updatedAt - dayMs, updatedAt, createdBy: author, updatedBy: author,
      draft: status === '草稿' ? draft : undefined,
      versions: status === '草稿' ? [] : [{ ...draft, id: id + '-v1', version: 1, publishedAt: updatedAt, publisher: author }],
    }
  })
}
