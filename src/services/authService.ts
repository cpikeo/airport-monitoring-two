import { newLocalId, readAirport } from './airportStore'
import { createVerifier, matchesVerifier } from './demoCredentials'
import { currentDirectory, lookupAccount, maySignIn, profileFor, saveDirectory, sessionDuration, type SystemAccount } from './directoryRegistry'
import { roleGrants } from './systemRoles'
import { challenge as runwayChallenge, signIn as runwaySignIn, disconnect } from '../runway/client'
let runwayTicket = ''

export interface AuthUser {
  account: string
  name: string
  phone: string
  roles: string[]
  accountId?: string
  sessionId?: string
}

export interface CredentialInput {
  account: string
  password: string
}

export interface AuthChallenge {
  id: string
  maskedPhone: string
  expiresAt: number
}

export const demoAuthConfig = {
  account: import.meta.env.VITE_DEMO_LOGIN_ACCOUNT || 'admin',
  password: import.meta.env.VITE_DEMO_LOGIN_PASSWORD || 'Airport@2026',
  phone: import.meta.env.VITE_DEMO_LOGIN_PHONE || '13800001234',
  smsCode: import.meta.env.VITE_DEMO_SMS_CODE || '582941',
  showSmsCode: import.meta.env.VITE_SHOW_DEMO_SMS_CODE !== 'false',
}

let activeChallenge: { id: string; userId: string; checksum: string; code: string; expiresAt: number; smsVerified: boolean } | undefined
type LoginResult = { user: AuthUser } | { changePassword: true }
const challengeDuration = 5 * 60_000

export function maskPhone(phone: string) {
  return phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2')
}

function logSignIn(accountName: string, account: SystemAccount | undefined, reason: string): never {
  const data = currentDirectory()
  saveDirectory({ ...data, signIns: [...data.signIns.slice(-999), {
    id: newLocalId(), userId: account?.id, account: accountName.slice(0, 64),
    name: account ? profileFor(account).name : '', at: Date.now(), client: navigator.userAgent, ok: false, reason,
  }] })
  throw new Error(reason)
}

function accountSignature(account: SystemAccount) {
  return JSON.stringify([account.account, account.verifier?.hash, account.authPhone, account.updatedAt, roleGrants(account.roleIds)])
}

function verifiedAccount(challengeId: string) {
  readAirport()
  const challenge = activeChallenge
  if (!challenge || challenge.id !== challengeId || challenge.expiresAt <= Date.now()) throw new Error('验证会话已失效，请重新获取验证码。')
  const account = currentDirectory().accounts.find(item => item.id === challenge.userId)
  if (!account || !maySignIn(account) || accountSignature(account) !== challenge.checksum) {
    activeChallenge = undefined
    throw new Error('账号状态已变化，请重新登录。')
  }
  return { challenge, account }
}

function blockedUntil(accountName: string) {
  const cutoff = Date.now() - 15 * 60_000
  let failures = 0
  for (const item of [...currentDirectory().signIns].reverse()) {
    if (item.account.toLowerCase() !== accountName.toLowerCase()) continue
    if (item.ok || item.at <= cutoff) break
    if (++failures === 5) return item.at + 15 * 60_000
  }
}

export async function verifyCredentials(input: CredentialInput): Promise<AuthChallenge> {
  readAirport()
  activeChallenge = undefined
  const accountName = input.account.trim()
  if (blockedUntil(accountName)) throw new Error('尝试次数过多，请 15 分钟后再试。')
  const account = lookupAccount(accountName)
  if (!account) return logSignIn(accountName, undefined, '账号或密码不正确。')
  if (!maySignIn(account)) return logSignIn(account.account, account, '账号不可用。')
  if (account.initialExpiresAt && account.initialExpiresAt <= Date.now()) {
    return logSignIn(account.account, account, '初始密码已失效，请联系管理员重置。')
  }
  const valid = account.verifier ? await matchesVerifier(input.password, account.verifier) : account.protected && input.password === demoAuthConfig.password
  readAirport()
  if (!valid) return logSignIn(account.account, account, '账号或密码不正确。')
  const current = lookupAccount(accountName)
  if (!current || !maySignIn(current) || accountSignature(account) !== accountSignature(current)) throw new Error('账号状态已变化，请重新登录。')
  const id = newLocalId()
  const ticket = await runwayChallenge(current.account,input.password).catch(()=>undefined)
  runwayTicket=ticket?.id||''
  const code = current.protected ? demoAuthConfig.smsCode : ticket?.code || String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0')
  activeChallenge = { id, userId: current.id, checksum: accountSignature(current), code, expiresAt: Date.now() + challengeDuration, smsVerified: false }
  return { id, maskedPhone: maskPhone(current.authPhone), expiresAt: activeChallenge.expiresAt }
}

export async function requestSmsCode(challengeId: string) {
  const { challenge } = verifiedAccount(challengeId)
  return { expiresIn: 60, devCode: demoAuthConfig.showSmsCode ? challenge.code : undefined }
}

function finishLogin(account: SystemAccount): AuthUser {
  const data = currentDirectory()
  const id = newLocalId()
  const at = Date.now()
  const name = profileFor(account).name
  saveDirectory({ ...data,
    accounts: data.accounts.map(item => item.id === account.id ? { ...account, lastLoginAt: at, phoneVerifiedAt: account.phoneVerifiedAt ?? at } : item),
    signIns: [...data.signIns.slice(-999), { id, userId: account.id, account: account.account, name, at, client: navigator.userAgent, ok: true }],
    sessions: [...data.sessions.filter(session => session.expiresAt > at), { id, userId: account.id, expiresAt: at + sessionDuration }],
  })
  activeChallenge = undefined
  return { account: account.account, accountId: account.id, sessionId: id, name, phone: maskPhone(account.authPhone), roles: roleGrants(account.roleIds) }
}

export async function verifySmsCode(challengeId: string, code: string): Promise<LoginResult> {
  const { challenge, account } = verifiedAccount(challengeId)
  if (blockedUntil(account.account)) throw new Error('尝试次数过多，请 15 分钟后再试。')
  if (code.trim() !== challenge.code) return logSignIn(account.account, account, '验证码不正确，请重新输入。')
  challenge.smsVerified = true
  if (account.mustChangePassword) return { changePassword: true }
  if(runwayTicket) await runwaySignIn(runwayTicket,code)
  else disconnect()
  return { user: finishLogin(account) }
}

export async function changeInitialPassword(challengeId: string, password: string): Promise<AuthUser> {
  const { challenge, account } = verifiedAccount(challengeId)
  if (!challenge.smsVerified || !account.mustChangePassword) throw new Error('请先完成身份验证。')
  if (password.length < 12 || password.length > 128 || !password.trim()) throw new Error('新密码须为 12–128 个字符。')
  if (account.verifier && await matchesVerifier(password, account.verifier)) throw new Error('请使用不同于初始密码的新密码。')
  const verifier = await createVerifier(password)
  if(runwayTicket) await runwaySignIn(runwayTicket,challenge.code,verifier)
  else disconnect()
  const { account: latest } = verifiedAccount(challengeId)
  return finishLogin({ ...latest, verifier, mustChangePassword: false, initialExpiresAt: undefined, passwordChangedAt: Date.now() })
}

export function resolveSession(user: AuthUser): AuthUser | undefined {
  const data = currentDirectory()
  if (!user.sessionId) {
    const builtin = lookupAccount(demoAuthConfig.account)
    if (builtin?.protected && builtin.account === user.account && maySignIn(builtin)) {
      return { ...user, accountId: builtin.id, roles: roleGrants(builtin.roleIds) }
    }
    return
  }
  const session = data.sessions.find(item => item.id === user.sessionId && item.userId === user.accountId && item.expiresAt > Date.now())
  if (!session) return
  const account = data.accounts.find(item => item.id === session.userId)
  if (!account || !maySignIn(account)) return
  return { account: account.account, accountId: account.id, sessionId: session.id,
    name: profileFor(account).name, phone: maskPhone(account.authPhone), roles: roleGrants(account.roleIds) }
}

export function closeSession(user: AuthUser) {
  if (!user.sessionId) return
  readAirport()
  const data = currentDirectory()
  const at = Date.now()
  saveDirectory({ ...data,
    sessions: data.sessions.filter(item => item.id !== user.sessionId),
    signIns: data.signIns.map(item => item.id === user.sessionId && !item.endedAt ? { ...item, endedAt: at } : item),
  })
}
