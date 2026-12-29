import { airportState, type AirportState } from './airportStore'

export type DepartmentKind = '组织分组' | '部门'
export interface DepartmentDraft {
  name: string
  code: string
  parentId: string
  kind: DepartmentKind
  leaderId: string
  phone: string
  order: number
  note: string
}
export interface DepartmentRecord extends DepartmentDraft {
  id: string
  enabled: boolean
  createdAt?: number
  updatedAt?: number
  deletedAt?: number
}
export interface DepartmentLog {
  id: string
  departmentId: string
  action: string
  operator: string
  at: number
  detail: string
}
export interface DepartmentState { records: DepartmentRecord[]; logs: DepartmentLog[] }
export interface DepartmentNode extends DepartmentRecord {
  effectiveEnabled: boolean
  children: DepartmentNode[]
}

function seed(id: string, name: string, parentId: string, order: number): DepartmentRecord {
  return { id, code: id.toUpperCase(), name, parentId, order, kind: parentId ? '部门' : '组织分组', enabled: true, leaderId: '', phone: '', note: '' }
}
const initial: DepartmentState = { records: [
  seed('ops', '运行保障', '', 10),
  seed('ops-center', '机场运行保障部', 'ops', 10),
  seed('ops-airfield', '场务部', 'ops', 20),
  seed('ops-lighting', '灯光保障部', 'ops', 30),
  seed('safety', '安全保障', '', 20),
  seed('safety-security', '机场安保部', 'safety', 10),
  seed('safety-fire', '消防救援部', 'safety', 20),
  seed('admin', '综合管理', '', 30),
  seed('admin-general', '综合管理部', 'admin', 10),
  seed('admin-it', '信息技术部', 'admin', 20),
], logs: [] }

export const departmentState = (state: AirportState = airportState.value) => state.departments ?? initial
export const departmentRecords = (state?: AirportState) => departmentState(state).records.filter(record => record.deletedAt === undefined)
export const departmentUrl = (id: string) => '#/admin/departments?id=' + encodeURIComponent(id)

export function departmentTree(records: readonly DepartmentRecord[]): DepartmentNode[] {
  const grouped = new Map<string, DepartmentRecord[]>()
  for (const record of records) {
    const siblings = grouped.get(record.parentId) ?? []
    siblings.push(record)
    grouped.set(record.parentId, siblings)
  }
  function children(parentId: string, parentEnabled: boolean): DepartmentNode[] {
    return (grouped.get(parentId) ?? []).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'zh-CN')).map(record => {
      const effectiveEnabled = parentEnabled && record.enabled
      return { ...record, effectiveEnabled, children: children(record.id, effectiveEnabled) }
    })
  }
  return children('', true)
}

export function departmentRows(nodes: readonly DepartmentNode[], collapsed: ReadonlySet<string> = new Set(), level = 1): { node: DepartmentNode; level: number }[] {
  return nodes.flatMap(node => [
    { node, level },
    ...(collapsed.has(node.id) ? [] : departmentRows(node.children, collapsed, level + 1)),
  ])
}

export function departmentPath(id: string, records = departmentRecords()): DepartmentRecord[] {
  const path: DepartmentRecord[] = []
  const seen = new Set<string>()
  while (id && !seen.has(id)) {
    const record = records.find(item => item.id === id)
    if (!record) break
    path.unshift(record)
    seen.add(id)
    id = record.parentId
  }
  return path
}

export function matchesDepartment(name: string | undefined, filter: string) {
  if (!filter || name === filter) return true
  const records = departmentRecords()
  const record = records.find(item => item.name === name)
  return Boolean(record && departmentPath(record.id, records).some(item => item.name === filter))
}

export function canAssignDepartment(name: string, retained?: string) {
  const records = departmentRecords()
  const record = records.find(item => item.name === name)
  return Boolean(record?.kind === '部门' && (name === retained || departmentPath(record.id, records).every(item => item.enabled)))
}

export function departmentDivision(name: string) {
  const records = departmentRecords()
  const record = records.find(item => item.name === name)
  const path = record ? departmentPath(record.id, records) : []
  return path.length > 1 ? path[0].name : ''
}
