<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import {
  Activity, Eye, EyeOff, Fingerprint, LockKeyhole, MessageSquareText,
  Plane, RadioTower, Server, ShieldCheck, UserRound,
} from 'lucide-vue-next'
import {
  changeInitialPassword, demoAuthConfig, requestSmsCode, verifyCredentials, verifySmsCode,
  type AuthChallenge, type AuthUser,
} from '@/services/authService'

const emit = defineEmits<{ authenticated: [user: AuthUser] }>()

const busy = ref(false)
const sending = ref(false)
const showPassword = ref(false)
const error = ref('')
const notice = ref('')
const demoCode = ref('')
const countdown = ref(0)
const challenge = ref<AuthChallenge>()
const changingPassword = ref(false)
const newPassword = ref('')
const confirmPassword = ref('')
const form = reactive({ account: demoAuthConfig.account, password: '', smsCode: '' })
let countdownTimer: number | undefined

const canSendAgain = computed(() => countdown.value === 0 && !sending.value)

function startCountdown(seconds: number) {
  window.clearInterval(countdownTimer)
  countdown.value = seconds
  countdownTimer = window.setInterval(() => {
    countdown.value -= 1
    if (countdown.value <= 0) window.clearInterval(countdownTimer)
  }, 1000)
}

function messageOf(reason: unknown) {
  return reason instanceof Error ? reason.message : '认证服务暂时不可用，请稍后重试'
}

async function sendCode() {
  if (!canSendAgain.value) return
  if (!form.account.trim() || !form.password) {
    error.value = '请先填写账号和密码，再获取短信验证码'
    return
  }
  sending.value = true
  error.value = ''
  notice.value = ''
  demoCode.value = ''
  try {
    challenge.value = await verifyCredentials({ account: form.account, password: form.password })
    const result = await requestSmsCode(challenge.value.id)
    startCountdown(result.expiresIn)
    demoCode.value = result.devCode || ''
    notice.value = `演示验证号码 +86 ${challenge.value.maskedPhone}，验证码 5 分钟内有效`
  } catch (reason) {
    error.value = messageOf(reason)
  } finally {
    sending.value = false
  }
}

async function submitLogin() {
  error.value = ''
  if (!challenge.value) {
    error.value = '请先获取短信验证码'
    return
  }
  if (!/^\d{6}$/.test(form.smsCode)) {
    error.value = '请输入 6 位短信验证码'
    return
  }

  busy.value = true
  try {
    const result = await verifySmsCode(challenge.value.id, form.smsCode)
    if ('changePassword' in result) {
      changingPassword.value = true
      notice.value = ''
      demoCode.value = ''
    } else emit('authenticated', result.user)
  } catch (reason) {
    error.value = messageOf(reason)
  } finally {
    busy.value = false
  }
}

async function saveNewPassword() {
  if (!challenge.value) return
  error.value = ''
  if (newPassword.value !== confirmPassword.value) {
    error.value = '两次输入的新密码不一致。'
    return
  }
  busy.value = true
  try { emit('authenticated', await changeInitialPassword(challenge.value.id, newPassword.value)) }
  catch (reason) { error.value = messageOf(reason) }
  finally { busy.value = false }
}

function restartLogin() {
  changingPassword.value = false
  newPassword.value = ''
  confirmPassword.value = ''
  form.password = ''
  error.value = ''
}

watch(() => [form.account, form.password], () => {
  if (!challenge.value) return
  challenge.value = undefined
  form.smsCode = ''
  notice.value = ''
  demoCode.value = ''
  countdown.value = 0
  window.clearInterval(countdownTimer)
})

onBeforeUnmount(() => window.clearInterval(countdownTimer))
</script>

<template>
  <main class="login-page">
    <header class="login-topbar">
      <div class="login-brand"><span><Plane :size="25" fill="currentColor" /></span><b>保山云瑞机场</b><i />5G-A 防侵入监测平台</div>
      <div class="environment-state"><em />本地演示 · 身份认证</div>
    </header>

    <section class="login-workspace">
      <div class="login-shell">
        <aside class="login-intro">
          <div class="intro-grid" />
          <div class="intro-orbit"><RadioTower :size="62" /><i /><i /></div>
          <div class="intro-copy">
            <span class="intro-kicker"><ShieldCheck :size="18" />机场安全态势统一入口</span>
            <h1>保山机场 5G-A<br>防侵入监测平台</h1>
            <p>融合地面围界、低空目标与多源感知数据，为机场运行安全提供实时监测、预警和联动处置能力。</p>
          </div>
          <div class="intro-capabilities">
            <div><RadioTower /><span><b>通感融合</b><small>5G-A 多源实时感知</small></span></div>
            <div><Activity /><span><b>实时监测</b><small>机场全域态势跟踪</small></span></div>
            <div><ShieldCheck /><span><b>安全管控</b><small>告警联动闭环处置</small></span></div>
          </div>
          <div class="intro-status"><span><i />本地演示</span><span>模拟短信验证</span></div>
        </aside>

        <section class="login-panel" aria-labelledby="login-title">
          <div class="login-panel-head">
            <span class="panel-icon"><Fingerprint :size="26" /></span>
            <div><h2 id="login-title">统一身份认证</h2><p>请完成双重身份验证后进入管理平台</p></div>
          </div>

          <div class="auth-steps" aria-label="登录步骤">
            <div class="active"><span>1</span><b>账号验证</b><small>账号与密码</small></div>
            <i />
            <div class="active"><span>2</span><b>手机验证</b><small>动态验证码</small></div>
          </div>

          <form v-if="changingPassword" class="login-form" @submit.prevent="saveNewPassword">
            <p class="auth-message success">请先修改初始密码，再进入系统。</p>
            <label for="new-password">新密码</label>
            <div class="login-input"><LockKeyhole :size="19" /><input id="new-password" v-model="newPassword" type="password" autocomplete="new-password" minlength="12" maxlength="128" required /></div>
            <label for="confirm-password">确认新密码</label>
            <div class="login-input"><LockKeyhole :size="19" /><input id="confirm-password" v-model="confirmPassword" type="password" autocomplete="new-password" required /></div>
            <p v-if="error" class="auth-message error" role="alert">{{ error }}</p>
            <button class="primary-login-button single-login-submit" :disabled="busy" type="submit">修改密码并登录</button>
            <button type="button" class="code-button single-login-submit" :disabled="busy" @click="restartLogin">返回登录</button>
          </form>
          <form v-else class="login-form" @submit.prevent="submitLogin">
            <label for="login-account">登录账号</label>
            <div class="login-input"><UserRound :size="19" /><input id="login-account" v-model.trim="form.account" autocomplete="username" placeholder="请输入登录账号" /></div>

            <label for="login-password">登录密码</label>
            <div class="login-input"><LockKeyhole :size="19" /><input id="login-password" v-model="form.password" :type="showPassword ? 'text' : 'password'" autocomplete="current-password" placeholder="请输入登录密码" /><button type="button" :aria-label="showPassword ? '隐藏密码' : '显示密码'" @click="showPassword = !showPassword"><EyeOff v-if="showPassword" :size="18" /><Eye v-else :size="18" /></button></div>

            <div v-if="demoAuthConfig.showSmsCode" class="demo-account"><Server :size="17" /><div><b>本地演示账号</b><span>账号 {{ demoAuthConfig.account }}　密码 {{ demoAuthConfig.password }}</span></div></div>

            <label for="login-code">手机验证码</label>
            <div class="code-row">
              <div class="login-input"><MessageSquareText :size="19" /><input id="login-code" v-model.trim="form.smsCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="请输入 6 位验证码" /></div>
              <button type="button" class="code-button" :disabled="!canSendAgain" @click="sendCode">{{ sending ? '发送中' : countdown ? `${countdown}s 后重发` : '获取验证码' }}</button>
            </div>
            <p v-if="notice" class="auth-message success">{{ notice }}</p>
            <div v-if="demoCode" class="demo-code"><span>本地演示验证码</span><strong>{{ demoCode }}</strong><small>接入真实短信服务后可关闭此提示</small></div>
            <p v-if="error" class="auth-message error" role="alert">{{ error }}</p>
            <button class="primary-login-button single-login-submit" :disabled="busy" type="submit"><span v-if="busy" class="button-spinner" />{{ busy ? '正在完成安全验证' : '安全登录' }}</button>
          </form>

          <footer class="login-security-note"><LockKeyhole :size="15" />登录行为将被记录，请勿在公共设备保存认证信息</footer>
        </section>
      </div>
    </section>

    <footer class="login-footer"><span>© 2026 保山云瑞机场</span><i />智慧机场安全运行管理系统</footer>
  </main>
</template>

<style scoped>
.login-page { position: fixed; inset: 0; overflow: auto; color: #1d3145; background: #edf3f7; }
.login-page::before { content: ''; position: fixed; inset: 0; pointer-events: none; background: radial-gradient(circle at 18% 25%, rgba(31, 125, 190, .1), transparent 32%), linear-gradient(rgba(27, 84, 126, .035) 1px, transparent 1px), linear-gradient(90deg, rgba(27, 84, 126, .035) 1px, transparent 1px); background-size: auto, 32px 32px, 32px 32px; }
.login-topbar { position: relative; z-index: 2; height: 72px; padding: 0 clamp(24px, 4vw, 72px); display: flex; align-items: center; justify-content: space-between; background: #fff; border-bottom: 1px solid #dce6ed; box-shadow: 0 2px 10px rgba(42, 73, 97, .06); }
.login-brand { display: flex; align-items: center; gap: 11px; color: #50667a; font-size: 15px; }.login-brand > span { width: 38px; height: 38px; display: grid; place-items: center; border-radius: 8px; color: #fff; background: linear-gradient(135deg, #1681c4, #075b9d); box-shadow: 0 6px 14px rgba(7, 91, 157, .22); }.login-brand b { color: #183a57; font-size: 18px; }.login-brand i { width: 1px; height: 22px; background: #d6e0e7; }
.environment-state { display: flex; align-items: center; gap: 8px; color: #60788a; font-size: 14px; }.environment-state em { width: 8px; height: 8px; border-radius: 50%; background: #2bb673; box-shadow: 0 0 0 4px rgba(43, 182, 115, .12); }
.login-workspace { position: relative; z-index: 1; min-height: calc(100vh - 118px); padding: 38px 24px; display: grid; place-items: center; }
.login-shell { width: min(1180px, 100%); min-height: 660px; display: grid; grid-template-columns: 1.06fr .94fr; overflow: hidden; border: 1px solid #d8e3ea; border-radius: 14px; background: #fff; box-shadow: 0 24px 60px rgba(34, 66, 91, .16); }
.login-intro { position: relative; overflow: hidden; padding: 64px 58px 38px; display: flex; flex-direction: column; color: #fff; background: linear-gradient(145deg, #0a3f6d 0%, #07588c 46%, #0878a3 100%); }
.login-intro::after { content: ''; position: absolute; width: 440px; height: 440px; right: -240px; bottom: -240px; border: 1px solid rgba(255,255,255,.13); border-radius: 50%; box-shadow: 0 0 0 68px rgba(255,255,255,.035), 0 0 0 138px rgba(255,255,255,.025); }
.intro-grid { position: absolute; inset: 0; opacity: .12; background-image: linear-gradient(rgba(255,255,255,.3) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.3) 1px, transparent 1px); background-size: 42px 42px; mask-image: linear-gradient(135deg, #000, transparent 70%); }
.intro-orbit { position: absolute; right: 50px; top: 56px; width: 110px; height: 110px; display: grid; place-items: center; color: #bdefff; border: 1px solid rgba(202, 241, 255, .35); border-radius: 50%; }.intro-orbit::before { content: ''; position: absolute; inset: 14px; border: 1px dashed rgba(202,241,255,.3); border-radius: 50%; animation: login-orbit 18s linear infinite; }.intro-orbit i { position: absolute; width: 8px; height: 8px; border-radius: 50%; background: #6ee8ff; box-shadow: 0 0 12px #6ee8ff; }.intro-orbit i:first-of-type { left: 5px; top: 50%; }.intro-orbit i:last-of-type { right: 12px; top: 16px; }
.intro-copy { position: relative; z-index: 1; max-width: 480px; margin-top: 72px; }.intro-kicker { display: flex; align-items: center; gap: 8px; color: #bdeaff; font-size: 15px; font-weight: 600; }.intro-copy h1 { margin: 22px 0 17px; font-size: 35px; line-height: 1.35; letter-spacing: 1px; }.intro-copy p { margin: 0; max-width: 455px; color: #d1e9f5; font-size: 16px; line-height: 1.9; }
.intro-capabilities { position: relative; z-index: 1; margin-top: 46px; display: grid; gap: 13px; }.intro-capabilities > div { display: flex; align-items: center; gap: 13px; width: 310px; padding: 11px 14px; border: 1px solid rgba(205,241,255,.18); border-radius: 8px; background: rgba(6, 43, 74, .22); }.intro-capabilities svg { width: 22px; color: #75eaff; }.intro-capabilities span { display: flex; flex-direction: column; gap: 2px; }.intro-capabilities b { font-size: 14px; }.intro-capabilities small { color: #b9ddeb; font-size: 13px; }
.intro-status { position: relative; z-index: 1; margin-top: auto; display: flex; gap: 25px; color: #c7e7f3; font-size: 13px; }.intro-status span { display: flex; align-items: center; gap: 8px; }.intro-status i { width: 7px; height: 7px; border-radius: 50%; background: #55e29b; box-shadow: 0 0 9px #55e29b; }
.login-panel { padding: 56px 56px 28px; display: flex; flex-direction: column; background: #fff; }
.login-panel-head { display: flex; align-items: center; gap: 14px; }.panel-icon { width: 48px; height: 48px; flex: none; display: grid; place-items: center; color: #0872b5; border-radius: 10px; background: #eaf5fc; }.login-panel-head h2 { margin: 0; color: #18344d; font-size: 25px; }.login-panel-head p { margin: 6px 0 0; color: #768b9b; font-size: 14px; }
.auth-steps { margin: 29px 0 27px; display: grid; grid-template-columns: 1fr 52px 1fr; align-items: center; }.auth-steps > div { display: grid; grid-template-columns: 34px 1fr; grid-template-rows: 18px 18px; column-gap: 9px; color: #8aa0b0; }.auth-steps > div > span { grid-row: 1 / 3; width: 34px; height: 34px; display: grid; place-items: center; border: 1px solid #cbd9e2; border-radius: 50%; background: #f7fafc; font-size: 14px; font-style: normal; }.auth-steps b { color: #60788a; font-size: 14px; }.auth-steps small { font-size: 12px; }.auth-steps > i { height: 1px; margin: 0 9px; background: #d8e2e8; }.auth-steps > div.active > span, .auth-steps > div.done > span { color: #fff; border-color: #0d83c5; background: #0d83c5; box-shadow: 0 0 0 4px rgba(13,131,197,.1); }.auth-steps > div.active b, .auth-steps > div.done b { color: #166a9c; }
.login-form { display: flex; flex-direction: column; }.login-form > label { margin: 0 0 8px; color: #344e63; font-size: 14px; font-weight: 600; }.login-form > .login-input { margin-bottom: 18px; }
.login-input { min-height: 46px; display: flex; align-items: center; gap: 10px; padding: 0 13px; border: 1px solid #cbd8e1; border-radius: 7px; background: #fbfdfe; color: #7b94a6; transition: border-color .2s, box-shadow .2s; }.login-input:focus-within { border-color: #1887c5; box-shadow: 0 0 0 3px rgba(24,135,197,.1); }.login-input input { flex: 1; min-width: 0; height: 44px; border: 0; outline: 0; color: #213a4f; background: transparent; font-size: 15px; }.login-input input::placeholder { color: #a4b4c0; }.login-input button { width: 30px; height: 30px; padding: 0; display: grid; place-items: center; border: 0; color: #7890a1; background: transparent; cursor: pointer; }.phone-prefix { padding-right: 9px; border-right: 1px solid #d7e1e7; color: #526b7e; font-size: 14px; }
.demo-account { margin: 0 0 16px; padding: 10px 12px; display: flex; align-items: center; gap: 10px; color: #587489; border: 1px solid #d7e7f1; border-radius: 7px; background: #f2f8fc; }.demo-account svg { color: #1883bc; }.demo-account div { display: flex; flex-direction: column; gap: 2px; }.demo-account b { color: #31536b; font-size: 13px; }.demo-account span { font-size: 12px; }
.primary-login-button { min-height: 47px; display: flex; align-items: center; justify-content: center; gap: 9px; border: 0; border-radius: 7px; color: #fff; background: linear-gradient(90deg, #0876b8, #0a8ec7); box-shadow: 0 8px 18px rgba(9, 118, 181, .2); font-size: 15px; font-weight: 700; cursor: pointer; transition: transform .18s, box-shadow .18s; }.primary-login-button:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 11px 22px rgba(9,118,181,.26); }.primary-login-button:disabled { opacity: .68; cursor: not-allowed; }
.button-spinner { width: 17px; height: 17px; border: 2px solid rgba(255,255,255,.35); border-top-color: #fff; border-radius: 50%; animation: login-spin .8s linear infinite; }
.verified-account { margin-bottom: 24px; padding: 14px; display: flex; align-items: center; gap: 11px; color: #20905d; border: 1px solid #cce8da; border-radius: 8px; background: #f0faf5; }.verified-account div { display: flex; flex-direction: column; gap: 3px; }.verified-account b { color: #276a4d; font-size: 14px; }.verified-account span { color: #628174; font-size: 13px; }
.code-row { display: grid; grid-template-columns: minmax(0, 1fr) 118px; gap: 10px; }.code-button { height: 46px; border: 1px solid #1681bd; border-radius: 7px; color: #0c70a8; background: #f3f9fc; font-size: 13px; cursor: pointer; }.code-button:disabled { color: #8ca0ad; border-color: #d5dfe5; cursor: not-allowed; }.auth-message { margin: 12px 0 0; font-size: 13px; line-height: 1.5; }.auth-message.error { color: #d54242; }.auth-message.success { color: #37805d; }
.demo-code { margin: 15px 0; padding: 13px 14px; display: grid; grid-template-columns: 1fr auto; align-items: center; border: 1px dashed #80bad8; border-radius: 8px; background: #f2f8fb; }.demo-code span { color: #55778d; font-size: 13px; }.demo-code strong { color: #0876b8; font-size: 20px; letter-spacing: 4px; }.demo-code small { grid-column: 1 / -1; margin-top: 4px; color: #8a9da9; font-size: 12px; }.single-login-submit { margin-top: 16px; }
.login-security-note { margin-top: auto; padding-top: 20px; display: flex; align-items: center; justify-content: center; gap: 7px; color: #899ba8; border-top: 1px solid #edf1f4; font-size: 12px; }
.login-footer { position: relative; z-index: 1; height: 46px; display: flex; align-items: center; justify-content: center; gap: 14px; color: #778b99; font-size: 13px; }.login-footer i { width: 1px; height: 13px; background: #bdc9d0; }
@keyframes login-spin { to { transform: rotate(360deg); } } @keyframes login-orbit { to { transform: rotate(360deg); } }
@media (max-width: 920px) { .login-shell { grid-template-columns: 1fr; width: min(540px, 100%); }.login-intro { display: none; }.login-panel { min-height: 650px; }.login-brand { font-size: 0; }.login-brand b { font-size: 17px; } }
@media (max-width: 560px) { .login-workspace { padding: 18px 12px; }.login-topbar { height: 62px; padding: 0 16px; }.environment-state { font-size: 12px; }.login-panel { min-height: 620px; padding: 36px 24px 24px; }.login-panel-head h2 { font-size: 22px; }.auth-steps { grid-template-columns: 1fr 34px 1fr; }.code-row { grid-template-columns: 1fr; }.code-button { width: 100%; }.login-footer { font-size: 12px; } }
</style>
