import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { runwayApi } from './server/runway'
import { fileURLToPath, URL } from 'node:url'

// Local demo servers share one SQLite database. Explicit deployment settings take precedence.
const localRunwayApi = (env: Record<string, string>) =>
  runwayApi({ VITE_RUNWAY_SEED_DATA: 'true', ...env })

export default defineConfig({
  plugins: [vue(), {
    name: 'airport-runway',
    configureServer(server) { server.middlewares.use(localRunwayApi(server.config.env)) },
    configurePreviewServer(server) { server.middlewares.use(localRunwayApi(server.config.env)) },
  }],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5173, strictPort: true, fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.runway/**'] } },
  preview: { port: 4173, strictPort: true },
  build: {
    target: 'es2020',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          vue: ['vue'],
          maplibre: ['maplibre-gl'],
          echarts: ['echarts/core', 'echarts/charts', 'echarts/components', 'echarts/renderers'],
          icons: ['lucide-vue-next'],
        },
      },
    },
  },
})
