<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { X } from 'lucide-vue-next'
import AdminSelect from './AdminSelect.vue'
import DepartmentSelect from './DepartmentSelect.vue'
import { reviewActions, terminalUrl, vehicleTypes, type ReviewAction, type VehicleDraft,
  type VehicleRecord, type VehicleRegistry, type VehicleReview } from '@/services/vehicleRegistry'

const props = defineProps<{ mode: 'create' | 'edit' | 'delete' | 'review'; registry: VehicleRegistry; vehicle?: VehicleRecord; review?: VehicleReview; canReauthorize?: boolean }>()
const emit = defineEmits<{ close: []; saved: [text: string] }>()
const title = { create: '新增车辆', edit: '编辑车辆', delete: '删除车辆', review: '准入权限复核' }[props.mode]
const original = props.vehicle
const editingVehicle = props.mode === 'create' || props.mode === 'edit'
const modal = ref<HTMLDialogElement>()
const error = ref('')
const draft = reactive<VehicleDraft>({
  callSign: original?.callSign ?? '', vehicleType: original?.vehicleType ?? '场务',
  department: original?.department ?? '', plateNumber: original?.plateNumber ?? '',
  brand: original?.brand ?? '', model: original?.model ?? '', color: original?.color ?? '',
})
const reviewAction = ref<ReviewAction>('保留有效授权')
const reviewNote = ref('')
const reviewOptions = computed(() => reviewActions.filter(action => action !== '重新授权' || props.canReauthorize))

function run(action: () => void) {
  error.value = ''
  try { action() } catch (cause) { error.value = cause instanceof Error ? cause.message : '操作失败，请重试。' }
}
function submit() {
  run(() => {
    if (editingVehicle) props.registry.save(draft, original?.id)
    if (props.mode === 'delete' && original) props.registry.remove(original.id)
    if (props.mode === 'review' && props.review) {
      props.registry.resolve(props.review.id, reviewAction.value, reviewNote.value)
      if (reviewAction.value === '重新授权' && props.review.terminalNumber) {
        window.location.hash = terminalUrl(props.review.terminalNumber, props.review.id)
        emit('saved', '已进入重新授权')
        return
      }
    }
    emit('saved', title + '已完成')
  })
}
onMounted(() => modal.value?.showModal())
</script>

<template>
  <dialog ref="modal" class="alarm-review-dialog badge-dialog" aria-labelledby="vehicle-dialog-title" @close="emit('close')">
    <form @submit.prevent="submit">
      <header class="alarm-review-header">
        <h3 id="vehicle-dialog-title">{{ title }}</h3>
        <button type="button" class="alarm-icon-button" aria-label="关闭窗口" @click="modal?.close()"><X :size="18" /></button>
      </header>
      <div class="alarm-review-body badge-dialog-body">
        <p v-if="original" class="badge-dialog-context">{{ original.callSign }} · {{ original.department }}</p>
        <div v-if="editingVehicle" class="badge-form-grid">
          <label><span>车辆呼号 <b>*</b></span><input v-model="draft.callSign" placeholder="如场务01" maxlength="32" required /></label>
          <AdminSelect v-model="draft.vehicleType" label="车辆类型" :options="vehicleTypes" required />
          <DepartmentSelect v-model="draft.department" label="所属部门 *" leaves-only />
          <label><span>车牌号</span><input v-model="draft.plateNumber" maxlength="32" placeholder="选填" /></label>
          <label><span>品牌</span><input v-model="draft.brand" maxlength="64" /></label>
          <label><span>型号</span><input v-model="draft.model" maxlength="64" /></label>
          <label><span>颜色</span><input v-model="draft.color" maxlength="32" /></label>
        </div>
        <p v-if="mode === 'delete'" class="alarm-confirm-prompt">确认删除此车辆档案？已绑定终端或存在未到期授权时，系统会拦截删除。历史记录将保留。</p>
        <template v-if="mode === 'review' && review">
          <p class="alarm-confirm-prompt">{{ review.cause }} · 涉及 {{ review.permitIds.length }} 条授权</p>
          <AdminSelect v-model="reviewAction" label="复核结果" :options="reviewOptions" />
          <label class="badge-revoke-note"><span>复核说明 <b>*</b></span><textarea v-model="reviewNote" rows="3" maxlength="500" required /></label>
          <p v-if="reviewAction === '重新授权'" class="badge-dialog-context">提交后将进入车载终端授权表单，需要重新选择授权方案或时段。</p>
        </template>
        <p v-if="error" class="alarm-form-error" role="alert">{{ error }}</p>
      </div>
      <footer class="alarm-review-footer">
        <button type="button" class="review-secondary" @click="modal?.close()">取消</button>
        <button type="submit" :class="mode === 'delete' ? 'review-danger' : 'review-primary'">{{ mode === 'delete' ? '确认删除' : mode === 'review' ? '提交复核' : '保存' }}</button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped src="../styles/admin-alarms.css"></style>
<style scoped src="../styles/admin-badges.css"></style>
