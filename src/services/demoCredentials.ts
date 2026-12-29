export interface PasswordVerifier { salt: string; hash: string }
const encode = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
const decode = (hex: string) => Uint8Array.from(hex.match(/.{2}/g) ?? [], byte => Number.parseInt(byte, 16))

async function derive(password: string, salt: Uint8Array<ArrayBuffer>) {
  if (!crypto.subtle) throw new Error('请通过本机地址或 HTTPS 使用账号管理。')
  const secret = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  return encode(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, secret, 256)))
}

export async function createVerifier(password: string): Promise<PasswordVerifier> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  return { salt: encode(salt), hash: await derive(password, salt) }
}

export async function matchesVerifier(password: string, verifier: PasswordVerifier) {
  const hash = await derive(password, decode(verifier.salt))
  let mismatch = hash.length ^ verifier.hash.length
  for (let index = 0; index < hash.length; index++) mismatch |= hash.charCodeAt(index) ^ verifier.hash.charCodeAt(index)
  return mismatch === 0
}

export async function issueInitialPassword() {
  const password = 'Aa1!' + encode(crypto.getRandomValues(new Uint8Array(12)))
  return { password, verifier: await createVerifier(password), expiresAt: Date.now() + 86400000 }
}
