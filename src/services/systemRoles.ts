import { computed } from 'vue'
import { permissions as runwayPermissions } from '../runway/domain'
import { airportState, type AirportState } from './airportStore'

export interface PermissionDefinition {
  id: string
  label: string
  detail: string
  implies?: readonly string[]
  restricted?: boolean
}

export const ADMIN_ROLE_ID = 'airport-admin'

export const permissionGroups: readonly { name: string; permissions: readonly PermissionDefinition[] }[] = [
  { name: '跑道进出与场务巡检', permissions: Object.entries(runwayPermissions).map(([key,label])=>({
    id:'runway-'+key,label,detail:'跑道业务 · '+label,
    implies: ['pre','entry','exit'].includes(key)?['runway-view','runway-status','runway-all']:key==='direct'?['runway-apply']:[],
  })) },
  { name: '监测与告警', permissions: [
    { id: 'monitor-viewer', label: '监测预警中心', detail: '查看监测大屏和实时目标。' },
    { id: 'alarm-viewer', label: '告警查询', detail: '查询告警与处置记录。' },
    { id: 'security-operator', label: '告警处置', detail: '处置告警，并可办理工牌和车载终端准入授权。', implies: ['alarm-viewer', 'badge-authorizer', 'terminal-authorizer'] },
  ] },
  { name: '设备与准入', permissions: [
    { id: 'plan-viewer', label: '授权方案查询', detail: '查看授权方案、版本及关联设备。' },
    { id: 'plan-editor', label: '授权方案编制', detail: '编辑方案并绘制空间规则，具有发布权限时可新增方案。', implies: ['plan-viewer'] },
    { id: 'plan-publisher', label: '授权方案发布', detail: '发布、启用或停用方案。', implies: ['plan-viewer'] },
    { id: 'plan-maintainer', label: '授权方案变更', detail: '删除方案，停用方案时可撤销尚未结束的授权。', implies: ['plan-viewer'] },
    { id: 'badge-viewer', label: '工牌查询', detail: '查看工牌档案及记录。' },
    { id: 'badge-manager', label: '工牌维护', detail: '维护工牌、人员绑定及启停状态。', implies: ['badge-viewer'] },
    { id: 'badge-plan-authorizer', label: '工牌方案授权', detail: '将已发布方案授权给工牌。', implies: ['badge-viewer'] },
    { id: 'badge-temporary-authorizer', label: '工牌临时授权', detail: '为工牌办理临时准入。', implies: ['badge-viewer'] },
    { id: 'badge-authorizer', label: '工牌准入授权与撤销', detail: '办理及撤销工牌准入授权。', implies: ['badge-plan-authorizer', 'badge-temporary-authorizer', 'monitor-viewer'] },
    { id: 'terminal-viewer', label: '车载终端查询', detail: '查看终端及关联车辆档案。', implies: ['vehicle-viewer'] },
    { id: 'terminal-manager', label: '车载终端维护', detail: '维护终端、车辆绑定及启停状态。', implies: ['terminal-viewer'] },
    { id: 'terminal-plan-authorizer', label: '车载终端方案授权', detail: '将已发布方案授权给车载终端。', implies: ['terminal-viewer'] },
    { id: 'terminal-temporary-authorizer', label: '车载终端临时授权', detail: '为车载终端办理临时准入。', implies: ['terminal-viewer'] },
    { id: 'terminal-authorizer', label: '车载终端准入授权与撤销', detail: '办理及撤销车载终端授权。', implies: ['terminal-plan-authorizer', 'terminal-temporary-authorizer', 'monitor-viewer'] },
  ] },
  { name: '车辆与组织', permissions: [
    { id: 'vehicle-viewer', label: '车辆查询', detail: '查看车辆及准入记录。' },
    { id: 'vehicle-manager', label: '车辆维护', detail: '维护车辆档案。', implies: ['vehicle-viewer'] },
    { id: 'vehicle-reviewer', label: '车辆准入复核', detail: '处理车辆准入复核。重新授权还需车载终端准入授权。', implies: ['vehicle-viewer'] },
    { id: 'person-viewer', label: '人员查询', detail: '查看人员档案及关联记录。' },
    { id: 'person-manager', label: '人员维护', detail: '维护人员档案及离职流程。', implies: ['person-viewer'] },
    { id: 'department-viewer', label: '部门查询', detail: '查看部门树及关联档案。' },
    { id: 'department-manager', label: '部门维护', detail: '维护组织架构及部门信息。', implies: ['department-viewer'] },
  ] },
  { name: '系统管理', permissions: [
    { id: 'holiday-view', label: '年度日历查看', detail: '查看年度节假日、补班日及配置明细。' },
    { id: 'holiday-editor', label: '年度日历维护', detail: '初始化年度并维护节假日草稿。', implies: ['holiday-view'] },
    { id: 'holiday-import', label: '节假日导入', detail: '校验并导入 Excel 草稿。', implies: ['holiday-editor'] },
    { id: 'holiday-export', label: '节假日导出', detail: '导出当前年度的节假日及补班配置。', implies: ['holiday-view'] },
    { id: 'holiday-impact', label: '授权影响查看', detail: '查看年度发布对工牌和车载终端授权的影响。', implies: ['holiday-view'] },
    { id: 'holiday-history', label: '年度日历版本查看', detail: '查看历史发布版本和差异。', implies: ['holiday-view'] },
    { id: 'holiday-publish', label: '年度日历发布', detail: '确认准入授权影响后发布或从历史版本生成草稿。', restricted: true, implies: ['holiday-editor', 'holiday-impact', 'holiday-history'] },
    { id: 'holiday-maintain', label: '历史日期维护', detail: '维护已过去的节假日日期并保留历史发布版本。', restricted: true },
    { id: 'user-viewer', label: '用户查询', detail: '查看用户档案、角色分配及登录记录。' },
    { id: 'role-viewer', label: '角色查询', detail: '查看角色、角色权限、关联账号及操作记录。' },
    { id: 'permission-viewer', label: '权限查询', detail: '查看权限目录、授权角色及关联账号。' },
    { id: 'system-log-viewer', label: '系统日志查询', detail: '查询和导出后台操作记录及登录记录。' },
    { id: 'audit-viewer', label: '组织与账号审计', detail: '查询部门、人员、用户、角色和权限。', implies: ['person-viewer', 'department-viewer', 'user-viewer', 'role-viewer', 'permission-viewer'] },
    { id: 'user-maintain', label: '用户维护', detail: '维护用户，分配角色和处理账号状态。', restricted: true, implies: ['user-viewer'] },
    { id: 'role-maintain', label: '角色维护', detail: '维护角色与其功能权限。', restricted: true, implies: ['role-viewer'] },
    { id: 'permission-maintain', label: '权限分配', detail: '从权限目录调整角色授权并查看影响。', restricted: true, implies: ['permission-viewer'] },
  ] },
]

export const permissionCatalog = permissionGroups.flatMap(group => group.permissions.map(permission => ({ ...permission, group: group.name })))
const permissionById = new Map(permissionCatalog.map(permission => [permission.id, permission]))
export const isAssignableGrant = (id: string) => permissionById.has(id) && !permissionById.get(id)?.restricted
export const permissionLabel = (id: string) => permissionById.get(id)?.label ?? id
export const permissionUrl = (id: string) => '#/admin/permissions?id=' + encodeURIComponent(id)

function expandGrant(id: string, result: Set<string>) {
  if (result.has(id) || !permissionById.has(id)) return
  result.add(id)
  for (const implied of permissionById.get(id)?.implies ?? []) expandGrant(implied, result)
}
const expandedGrants = new Map(permissionCatalog.map(({ id }) => {
  const keys = new Set<string>()
  expandGrant(id, keys)
  return [id, keys] as const
}))

export function hasPermission(grants: readonly string[], id: string) {
  return permissionById.has(id) && ((grants.includes(ADMIN_ROLE_ID) && !explicitRunwayGrants.has(id)) || grants.some(grant =>
    isAssignableGrant(grant) && expandedGrants.get(grant)?.has(id)))
}

const explicitRunwayGrants=new Set(['runway-direct'])
export function effectivePermissionIds(grants: readonly string[]) {
  if (grants.includes(ADMIN_ROLE_ID)) return permissionCatalog.filter(item=>hasPermission(grants,item.id)).map(item => item.id)
  const result = new Set<string>()
  for (const grant of grants) {
    if (isAssignableGrant(grant)) expandedGrants.get(grant)?.forEach(id => result.add(id))
  }
  return permissionCatalog.filter(item => result.has(item.id)).map(item => item.id)
}

export function permissionSources(grants: readonly string[], id: string) {
  return grants.filter(grant => isAssignableGrant(grant) && expandedGrants.get(grant)?.has(id))
}
export interface RoleDraft {
  label: string
  code: string
  description: string
  order: number
  grants: string[]
}
export interface SystemRole extends RoleDraft {
  id: string
  enabled: boolean
  builtIn: boolean
  createdAt?: number
  updatedAt?: number
  deletedAt?: number
}
export interface RoleLog {
  id: string
  roleId: string
  action: string
  operator: string
  at: number
  detail: string
  permissions?: { added: string[]; removed: string[] }
}
export interface RoleState { records: SystemRole[]; logs: RoleLog[] }

const seeds = [
  ['runway-worker','跑道申请人员','本人进出业务',['runway-apply']],
  ['runway-patrol','场务巡检人员','巡检及关联进出',['runway-apply','runway-patrol']],
  ['runway-tower','塔台审批人员','跑道业务审批与查询',['runway-view','runway-all','runway-status','runway-pre','runway-entry','runway-exit','runway-track','monitor-viewer','alarm-viewer']],
  ['runway-reader','跑道业务查看人员','只读查询',['runway-view','runway-inspections','runway-all','runway-status']],
  [ADMIN_ROLE_ID, '系统管理员', '管理平台各业务及系统配置。', [ADMIN_ROLE_ID]],
  ['monitor-viewer', '监测查看人员', '查看监测预警中心。', ['monitor-viewer']],
  ['security-operator', '告警处置人员', '处理告警和准入业务。', ['security-operator']],
  ['device-manager', '设备管理人员', '维护工牌与车载终端。', ['badge-manager', 'terminal-manager']],
  ['admission-operator', '准入授权人员', '办理工牌与车载终端准入。', ['badge-authorizer', 'terminal-authorizer']],
  ['person-manager', '人员管理人员', '维护人员档案。', ['person-manager']],
  ['department-manager', '部门管理人员', '维护组织架构。', ['department-manager']],
  ['vehicle-manager', '车辆管理人员', '维护车辆档案。', ['vehicle-manager']],
  ['vehicle-reviewer', '车辆准入复核人员', '复核车辆准入权限。', ['vehicle-reviewer']],
  ['audit-viewer', '审计查看人员', '查询组织、设备、车辆及告警。', ['audit-viewer', 'badge-viewer', 'terminal-viewer', 'alarm-viewer', 'vehicle-viewer']],
] as const
const seedRoles = seeds.map(([id, label, description, grants], index): SystemRole =>
  ({ id, code: id, label, description, grants: [...grants], order: (index + 1) * 10, enabled: true, builtIn: true }))

export function roleState(state: AirportState = airportState.value): RoleState {
  // 合并新增的预置角色，同时保留已存档的配置。
  const stored = state.roles ?? { records: [], logs: [] }
  const overrides = new Map(stored.records.map(record => [record.id, record]))
  const records = seedRoles.map(seed => {
    const record = overrides.get(seed.id)
    if (!record || seed.id === ADMIN_ROLE_ID) return seed
    return { ...record, code: seed.code, builtIn: true, deletedAt: undefined }
  }).concat(stored.records.filter(record => !seedRoles.some(seed => seed.id === record.id)))
  return { ...stored, records }
}

export const roleRecords = computed(() => roleState().records.filter(role => role.deletedAt === undefined)
  .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'zh-CN')))
export const roleLabels = (ids: readonly string[]) => ids.map(id => {
  const role = roleRecords.value.find(item => item.id === id)
  return role ? role.label + (role.enabled ? '' : '（停用）') : id
})

export function roleGrants(ids: readonly string[], records: readonly SystemRole[] = roleRecords.value) {
  return [...new Set(records.filter(role => ids.includes(role.id) && role.enabled && !role.deletedAt)
    .flatMap(role => role.id === ADMIN_ROLE_ID ? [ADMIN_ROLE_ID] : role.grants.filter(isAssignableGrant)))].sort()
}

export const rolePermissions = (grants: readonly string[]) => {
  return { maintain: hasPermission(grants, 'role-maintain'), view: hasPermission(grants, 'role-viewer') }
}
export const roleUrl = (id: string) => '#/admin/roles?id=' + encodeURIComponent(id)
