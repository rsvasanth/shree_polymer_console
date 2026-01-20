import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import tailwindcss from '@tailwindcss/vite'
import { proxyOptions } from './proxyOptions'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 8081,
    host: true,
    proxy: proxyOptions,
    hmr: {
      clientPort: 8081,
      host: 'localhost',
    }
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src')
    }
  },
  build: {
    outDir: '../shree_polymer_console/public/dash',
    emptyOutDir: true,
    target: 'es2015',
  },
})
