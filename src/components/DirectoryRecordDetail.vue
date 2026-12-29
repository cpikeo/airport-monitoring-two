<script setup lang="ts">
import AdminSelect from './AdminSelect.vue'
import { computed, ref } from 'vue'
import { ArrowLeft } from 'lucide-vue-next'
import DeviceDetailCard from './DeviceDetailCard.vue'
import { formatAlarmTimestamp } from '@/data/alarmManagement'
import { maskPhone } from '@/services/authService'
import { badgePermitZoneLabel, badgeSchemeLabels } from '@/services/badgeAuthorization'
import type { BadgeRegistry } from '@/services/badgeRegistry'
import { currentDirectory, profileFor, sessionDuration, type DirectoryRegistry, type SystemAccount } from '@/services/directoryRegistry'
import { roleLabels } from '@/services/systemRoles'
import type { Employee } from '@/services/personnel'

const props = defineProps<{ registry: DirectoryRegistry; badges: BadgeRegistry; person?: Employee; account?: SystemAccount; now: number }>()
const personMode = computed(() => Boolean(props.person))
const managedAccount = computed(() => props.account ?? (props.person && props.registry.accountFor(props.person.id)))
const profile = computed(() => props.person ?? (props.account && profileFor(props.account)))
const badge = computed(() => props.person && props.badges.devices.value.find(device => device.personId === props.person?.id))
const permits = computed(() => props.badges.activePermits(badge.value?.number, props.now))
const sections = computed(() => {
  const account = managedAccount.value
  const person = props.person
  if (person) {
    const device = badge.value
    const runtime = device && props.badges.runtimeFor(device, props.now)
    return [
      { title: '人员基础信息', items: [
        ['姓名', person.name], ['工号', person.id], ['联系电话', person.phone], ['所属部门', person.department],
        ['岗位', person.position], ['人员状态', person.status], ['备注', person.note], ['离职时间', formatAlarmTimestamp(person.leftAt)],
        ['创建人员', person.createdBy], ['创建时间', formatAlarmTimestamp(person.createdAt)],
        ['更新人员', person.updatedBy], ['更新时间', formatAlarmTimestamp(person.updatedAt)],
      ] },
      { title: '关联工牌', items: [
        ['工牌编号', device?.number || '未绑定'], ['在线状态', runtime && (runtime.online ? '在线' : '离线')],
        ['工牌状态', device && (device.enabled ? '启用' : '禁用')], ['绑定时间', formatAlarmTimestamp(device?.boundAt)],
      ] },
      { title: '系统账号', href: account && props.registry.permissions.users ? '#/admin/users?id=' + encodeURIComponent(account.id) : undefined, items: [
        ['系统用户名', account?.account || '未开通'], ['账号状态', account && (account.enabled ? '启用' : '禁用')],
        ['系统角色', account && roleLabels(account.roleIds).join('、')], ['最后登录', formatAlarmTimestamp(account?.lastLoginAt)],
      ] },
    ]
  }
  if (!account) return []
  const linkedPerson = props.registry.employees.value.find(employee => employee.id === account.employeeId)
  const active = currentDirectory().sessions.filter(item => item.userId === account.id && item.expiresAt > props.now).length
  return [
    { title: '账号基础信息', items: [
      ['系统用户名', account.account], ['用户类型', account.employeeId ? '人员关联用户' : '独立系统用户'],
      ['账号状态', account.enabled ? '启用' : '禁用'], ['创建人员', account.createdBy], ['创建时间', formatAlarmTimestamp(account.createdAt)],
      ['最后登录', formatAlarmTimestamp(account.lastLoginAt)], ['账号备注', account.note],
    ] },
    { title: account.employeeId ? '关联人员信息' : '用户信息',
      href: linkedPerson && props.registry.permissions.people ? '#/admin/personnel?id=' + encodeURIComponent(linkedPerson.id) : undefined, items: [
        ['姓名', profile.value?.name], ['工号', account.employeeId], ['联系电话', profile.value?.phone], ['所属部门', profile.value?.department],
        ['岗位', profile.value && 'position' in profile.value ? profile.value.position : undefined],
        ['人员状态', profile.value && 'status' in profile.value ? (profile.value.deletedAt ? '已删除' : profile.value.status) : undefined],
      ] },
    { title: '角色和登录安全', items: [
      ['系统角色', roleLabels(account.roleIds).join('、')], ['认证手机号', maskPhone(account.authPhone)],
      ['演示手机号验证', account.phoneVerifiedAt !== undefined ? '已完成' : '待首次验证'],
      ['首次密码修改', account.mustChangePassword ? '待修改' : '已完成'],
      ['最近密码修改', formatAlarmTimestamp(account.passwordChangedAt)], ['在线会话', active + ' 个'],
    ] },
  ]
})
const tab = ref(props.person ? '操作日志' : '登录记录')
const result = ref('')
const date = ref('')
const signIns = computed(() => props.account ? props.registry.signInsFor(props.account).filter(item => (
  (!result.value || item.ok === (result.value === '成功')) && (!date.value || formatAlarmTimestamp(item.at).startsWith(date.value))
)) : [])
const audit = computed(() => props.registry.logs.value.filter(log => log.subject === props.person?.id || log.subject === managedAccount.value?.id).slice().reverse())
const badgeAudit = computed(() => props.person ? props.badges.logsForPerson(props.person.id) : [])
</script>

<template>
  <article class="badge-detail" aria-labelledby="directory-detail-title">
    <header class="badge-detail-header">
      <a class="admin-back-icon" :href="personMode ? '#/admin/personnel' : '#/admin/users'" aria-label="返回列表" title="返回列表">
        <ArrowLeft :size="18" aria-hidden="true" />
      </a>
      <h2 id="directory-detail-title" tabindex="-1">{{ personMode ? '人员详情' : '用户详情' }}</h2>
      <span>{{ person?.name || account?.account }}</span>
    </header>
    <div class="badge-detail-grid">
      <DeviceDetailCard v-for="section in sections" :key="section.title" :title="section.title">
        <div class="device-detail-record">
          <dl class="device-detail-fields">
            <div v-for="[label, value] in section.items" :key="label"><dt>{{ label }}</dt><dd>{{ value || '—' }}</dd></div>
          </dl>
          <div v-if="section.href" class="device-detail-record-actions"><a class="badge-link" :href="section.href">查看详情</a></div>
        </div>
      </DeviceDetailCard>
      <DeviceDetailCard v-if="personMode" title="当前准入权限">
        <p v-if="!permits.length" class="device-detail-empty">未准入</p>
        <div v-for="{ permit, endsAt } in permits" :key="permit.id" class="device-detail-record">
          <dl class="device-detail-fields">
            <div><dt>授权区域</dt><dd>{{ badgePermitZoneLabel(permit) }}</dd></div>
            <div><dt>授权方案</dt><dd>{{ badgeSchemeLabels[permit.rule.scheme] }}</dd></div>
            <div><dt>准入状态</dt><dd data-detail-tone="positive">已准入</dd></div>
            <div><dt>本时段截止</dt><dd>{{ formatAlarmTimestamp(endsAt) }}</dd></div>
          </dl>
        </div>
      </DeviceDetailCard>
    </div>
    <section aria-label="历史记录">
      <nav class="admin-tabs" aria-label="记录类型">
        <button v-for="name in (personMode ? ['操作日志', '工牌记录'] : ['登录记录', '操作日志'])" :key="name" type="button" :aria-pressed="tab === name" @click="tab = name">{{ name }}</button>
      </nav>
      <DeviceDetailCard :title="tab">
        <div v-if="tab === '登录记录'" class="device-detail-record badge-dialog-body">
          <div class="badge-form-grid">
            <label><span>登录日期</span><input v-model="date" type="date" /></label>
            <AdminSelect v-model="result" label="登录结果" clearable
              :options="[{ value: '', label: '全部' }, '成功', '失败']" />
          </div>
          <div class="badge-data-scroll directory-log-table" role="region" aria-label="登录记录列表" tabindex="0">
            <table class="badge-detail-table">
              <thead><tr><th>登录时间</th><th>登录用户名</th><th>姓名</th><th>登录方式</th><th>来源 IP</th><th>客户端</th><th>结果</th><th>结束时间</th></tr></thead>
              <tbody>
                <tr v-for="log in signIns" :key="log.id">
                  <td>{{ formatAlarmTimestamp(log.at) }}</td><td>{{ log.account }}</td><td>{{ log.name || '—' }}</td>
                  <td>密码 + 演示验证码</td><td>—</td><td class="directory-client">{{ log.client }}</td>
                  <td :data-detail-tone="log.ok ? 'positive' : 'negative'">{{ log.ok ? '成功' : log.reason }}</td>
                  <td>{{ formatAlarmTimestamp(log.endedAt ?? (log.ok && log.at + sessionDuration <= now ? log.at + sessionDuration : undefined)) || '—' }}</td>
                </tr>
                <tr v-if="!signIns.length"><td colspan="8">暂无符合条件的登录记录</td></tr>
              </tbody>
            </table>
          </div>
        </div>
        <div v-else class="device-detail-record badge-data-scroll" role="region" :aria-label="tab + '列表'" tabindex="0">
          <table class="badge-detail-table">
            <thead><tr><th>操作时间</th><th>操作</th><th>操作人员</th><th>结果</th><th>记录</th></tr></thead>
            <tbody v-if="tab === '工牌记录'">
              <tr v-for="log in badgeAudit" :key="log.id">
                <td>{{ formatAlarmTimestamp(log.at) }}</td><td>{{ log.action }}</td><td>{{ log.operator }}</td><td>{{ log.result }}</td><td>{{ log.badgeNumber }}</td>
              </tr>
              <tr v-if="!badgeAudit.length"><td colspan="5">暂无工牌记录</td></tr>
            </tbody>
            <tbody v-else>
              <tr v-for="log in audit" :key="log.id">
                <td>{{ formatAlarmTimestamp(log.at) }}</td><td>{{ log.action }}</td><td>{{ log.operator }}</td>
                <td :data-detail-tone="log.ok ? 'positive' : 'negative'">{{ log.ok ? '成功' : '失败' }}</td><td class="directory-client">{{ log.detail }}</td>
              </tr>
              <tr v-if="!audit.length"><td colspan="5">暂无操作日志</td></tr>
            </tbody>
          </table>
        </div>
      </DeviceDetailCard>
    </section>
  </article>
</template>

<style scoped src="../styles/admin-badges.css"></style>
<style scoped>
.directory-log-table { margin-top: 12px; }
.badge-detail-table td.directory-client { min-width: 14em; white-space: normal; overflow-wrap: anywhere; }
</style>
