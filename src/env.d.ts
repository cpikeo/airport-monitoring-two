/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_MAP_STYLE_URL?: string
  readonly VITE_MAPTILER_KEY?: string
  readonly VITE_API_BASE_URL?: string
  readonly VITE_DEMO_LOGIN_ACCOUNT?: string
  readonly VITE_DEMO_LOGIN_PASSWORD?: string
  readonly VITE_DEMO_LOGIN_PHONE?: string
  readonly VITE_DEMO_SMS_CODE?: string
  readonly VITE_SHOW_DEMO_SMS_CODE?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
