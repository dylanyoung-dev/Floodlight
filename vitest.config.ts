import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// The renderer's "@" alias (see electron.vite.config.ts), for tests that import renderer modules.
export default defineConfig({
  resolve: { alias: { '@': resolve(__dirname, 'src/renderer/src') } }
})
