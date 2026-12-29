<script setup lang="ts">
import { SquarePen, UserRound } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import {
  Form as VanForm,
  Field as VanField,
  Button as VanButton,
  Cell as VanCell,
  CellGroup as VanCellGroup,
  Collapse as VanCollapse,
  CollapseItem as VanCollapseItem,
  NoticeBar as VanNoticeBar,
  Stepper as VanStepper,
} from 'vant'
import { board, has } from '../client'
import {
  actions,
  earliestEntry,
  entryConfirmation,
  display,
  last,
  units,
  reasons,
  patrolReasons,
  checks,
  codes,
  positions,
  species,
  questions,
  guidance,
  type Job,
  type Action,
  type Form,
} from '../domain'
import ChoiceField from './ChoiceField.vue'
import SelectField from './SelectField.vue'
import RosterField from './RosterField.vue'
import DateTimeField from './DateTimeField.vue'

const props = defineProps<{ action: Action; job?: Job }>()
const emit = defineEmits<{ save: []; method: [value: 'direct' | 'pre'] }>()
const f = defineModel<Form>({ required: true })
const expanded = ref<string[]>([])
const instructions = computed(() => props.job?.history.filter((e) => e.action === 'instruction') || [])
const approval = computed(() => props.job && entryConfirmation(props.job))
const savedDirection = computed(() => props.job && last(props.job, 'direction')?.data)
const timeLabel: Partial<Record<Action, string>> = {
  linked: '申请进入时间',
  exit: '实际退出时间',
  handover: '移交时间',
  instruction: '实际进入时间',
  actual: '实际进入时间',
}
const required = [{ required: true, validator: (v: string) => !!v?.trim(), message: '请填写此项' }]
function offset(s: string, minutes: number) {
  return new Date(Date.parse(s + 'Z') + minutes * 60000).toISOString().slice(0, 16)
}
const now = computed(() => board.value!.now)
const earliestEnd = computed(() => offset(f.value.start && f.value.start > now.value ? f.value.start : now.value, 1))
watch([now, () => f.value.start], () => {
  if (props.action !== 'pre' && props.action !== 'direct') return
  if (f.value.start && f.value.start < now.value) f.value.start = ''
  if (f.value.end && f.value.end < earliestEnd.value) f.value.end = ''
}, { immediate: true })
const minTime = computed(() => {
  const job = props.job
  if (!job) return
  switch (props.action) {
    case 'instruction':
    case 'actual':
      return earliestEntry(job)
    case 'linked':
      return job.start > now.value ? job.start : now.value
    case 'exit':
      return job.entered
    case 'handover':
      return job.released
  }
})
const maxTime = computed(() => {
  const end = props.job?.end
  if (end && (props.action === 'linked' || (['instruction', 'actual'].includes(props.action) && end <= now.value))) return offset(end, -1)
  return now.value
})
const hint = computed(() => {
  switch (props.action) {
    case 'instruction':
    case 'actual':
      return '塔台进入指令同步自进入跑道申请确认。请在实际进入跑道后填写时间并保存。'
    case 'first':
    case 'second':
      return '请在人工通报后如实记录中心圆报告结果。'
    case 'exit':
      return props.job?.patrol ? '请完成退出检查，确认全部人员和车辆已退出跑道。' : '请确认全部人员和车辆已退出跑道，再提交退出申请。'
    case 'handover':
      return '塔台已确认退出，请记录地面保护区移交或接收情况。'
  }
})
</script>

<template>
  <VanForm
    v-if="board"
    id="runway-form"
    class="job-form"
    scroll-to-error
    :submit-on-enter="false"
    @submit="emit('save')"
  >
    <VanNoticeBar v-if="hint" class="mobile-note" left-icon="info-o" wrapable :scrollable="false" :text="hint" />
    <VanCellGroup v-if="action === 'second' && job" inset>
      <VanCell
        :title="actions.first"
        :value="last(job, 'first')?.data.result"
        :label="display(last(job, 'first')?.at)"
      />
    </VanCellGroup>
    <VanCellGroup v-if="action === 'prep'" inset>
      <ChoiceField
        v-for="(q, i) in questions"
        :key="q"
        v-model="f.answers[i]"
        :title="q"
        :options="['是', '否']"
      />
      <VanCollapse v-model="expanded">
        <VanCollapseItem name="guide" title="检查说明" icon="description">{{ guidance }}</VanCollapseItem>
      </VanCollapse>
    </VanCellGroup>
    <template v-if="action === 'pre' || action === 'direct'">
      <VanCellGroup v-if="job?.patrol && job.state === '准备中'" inset>
        <ChoiceField
          title="巡检申请方式"
          :options="has('direct') ? ['关联预申请', '直接申请'] : ['关联预申请']"
          :model-value="action === 'pre' ? '关联预申请' : '直接申请'"
          @update:model-value="emit('method', $event === '直接申请' ? 'direct' : 'pre')"
        />
      </VanCellGroup>
      <VanCellGroup inset>
        <SelectField v-model="f.unit" title="申请单位" :options="units" />
        <VanField
          v-if="f.unit === '其他'"
          v-model="f.otherUnit"
          label="单位名称"
          placeholder="其他单位名称"
          required
          maxlength="200"
          :rules="required"
        />
        <ChoiceField
          v-if="job?.patrol"
          v-model="f.causes"
          title="巡检原因（多选）"
          multi
          :options="patrolReasons"
        />
        <template v-else>
          <SelectField v-model="f.reason" title="申请原因" :options="reasons" />
          <VanField
            v-if="f.reason === '其他'"
            v-model="f.otherReason"
            label="原因说明"
            type="textarea"
            autosize
            rows="2"
            placeholder="其他申请原因"
            required
            maxlength="200"
            :rules="required"
          />
        </template>
      </VanCellGroup>
      <VanCellGroup inset>
        <DateTimeField v-model="f.start" title="开始时间" :initial="offset(now, 10)" :min="now" />
        <DateTimeField
          v-model="f.end"
          title="结束时间"
          :initial="offset(f.start || offset(now, 10), 60)"
          :min="earliestEnd"
        />
      </VanCellGroup>
      <VanCellGroup inset>
        <RosterField v-model="f.people" title="作业人员" :members="board.people" />
        <RosterField v-model="f.vehicles" title="作业车辆" :members="board.vehicles" optional />
      </VanCellGroup>
    </template>
    <p v-if="job && job.end <= now && (action === 'instruction' || action === 'actual')" class="mobile-error">
      计划时段已结束。若未进入，请联系塔台核实并终止。若已进入，请如实补登实际进入时间。
    </p>
    <VanCellGroup v-if="action === 'instruction' || action === 'actual'" inset>
      <VanCell title="塔台进入指令" :value="approval?.data.result || '未确认'"
        :label="approval && '确认时间 ' + display(approval.at)" />
      <template v-if="job?.patrol">
        <template v-if="savedDirection">
          <VanCell title="运行方向" :value="savedDirection.direction" />
          <VanCell title="等待位置" :value="savedDirection.position" />
        </template>
        <template v-else>
          <ChoiceField v-model="f.direction" title="运行方向" :options="['19', '01']" />
          <ChoiceField v-model="f.position" title="等待位置" :options="positions" />
        </template>
      </template>
      <VanCollapse v-if="instructions.length" v-model="expanded">
        <VanCollapseItem name="history" :title="'历史指令（' + instructions.length + '）'">
          <VanCell
            v-for="(event, i) in instructions"
            :key="i"
            :title="event.data.result"
            :value="event.by"
            :label="[display(event.at), event.data.note].join(' ')"
          />
        </VanCollapseItem>
      </VanCollapse>
    </VanCellGroup>
    <VanCellGroup v-if="action === 'first' || action === 'second'" inset>
      <ChoiceField v-model="f.result" title="通过中心圆是否报告" :options="['是', '否']" />
    </VanCellGroup>
    <template v-if="action === 'birds' || action === 'drive'">
      <VanCellGroup v-for="k in ['seen', 'killed'] as const" :key="k" inset class="mobile-birds">
        <VanCell :title="k === 'seen' ? '发现鸟类（选填）' : '击杀鸟类（选填）'" center>
          <VanButton
            size="small"
            type="primary"
            plain
            icon="plus"
            title="添加明细"
            aria-label="添加明细"
            @click="f[k].push({ name: '', count: '', note: '' })"
          />
        </VanCell>
        <div v-for="(bird, i) in f[k]" :key="i" class="mobile-bird">
          <SelectField v-model="bird.name" title="鸟类名称" :options="species" />
          <VanField
            label="数量（只）"
            required
            :rules="[
              {
                validator: () =>
                  bird.count !== '' &&
                  Number.isSafeInteger(bird.count) &&
                  (Number(bird.count) > 0 || (bird.name === '其他' && f[k].length === 1)),
                message: '请输入有效数量',
              },
            ]"
          >
            <template #input>
              <VanStepper v-model="bird.count" :min="0" allow-empty integer placeholder="数量" />
            </template>
            <template #button>
              <VanButton
                plain
                type="danger"
                size="small"
                icon="delete-o"
                aria-label="删除明细"
                @click="f[k].splice(i, 1)"
              />
            </template>
          </VanField>
          <VanField v-model="bird.note" label="说明" placeholder="选填" maxlength="200" />
        </div>
      </VanCellGroup>
      <VanCellGroup inset>
        <ChoiceField v-model="f.result" title="是否将鸟类驱赶出飞行区" :options="['是', '否']" optional />
      </VanCellGroup>
    </template>
    <VanCellGroup v-if="action === 'exit' && job?.patrol" inset>
      <ChoiceField v-model="f.items" title="检查结果（多选）" multi :options="checks" />
      <VanField
        v-if="f.items.includes('其他')"
        v-model="f.detail"
        label="其他检查"
        required
        maxlength="200"
        placeholder="其他检查情况"
        :rules="required"
      />
      <ChoiceField v-model="f.result" title="适航情况" :options="['是', '否']" />
      <VanField
        v-if="f.result === '否'"
        v-model="f.unsafe"
        label="原因"
        required
        maxlength="200"
        placeholder="不适航原因"
        :rules="required"
      />
      <ChoiceField v-model="f.code" title="跑道状况代码" :options="codes" />
    </VanCellGroup>
    <VanCellGroup v-if="action === 'handover'" inset>
      <ChoiceField v-model="f.result" title="移交 / 接收" :options="['移交', '接收']" />
    </VanCellGroup>
    <VanCellGroup v-if="timeLabel[action]" inset>
      <DateTimeField v-model="f.time" :title="timeLabel[action]!" :initial="now" :min="minTime" :max="maxTime" />
    </VanCellGroup>
    <VanCellGroup inset class="comment-card">
      <VanField
        label-align="top"
        v-model="f.note"
        type="textarea"
        label="备注"
        placeholder="请输入备注（选填）"
        rows="2"
        autosize
        maxlength="200"
        show-word-limit
      >
        <template #left-icon><SquarePen /></template>
      </VanField>
      <p v-if="!['pre', 'direct', 'linked', 'prep'].includes(action)" class="mobile-stamp">
        <span><UserRound />记录人员：{{ board.actor.name }}</span><span>记录时间：{{ display(now) }}</span>
      </p>
    </VanCellGroup>
  </VanForm>
</template>
