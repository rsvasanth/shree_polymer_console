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
    alias: [
      { find: '@', replacement: path.resolve(__dirname, 'src') },
      // Carbon's @font-face src urls default to '~@ibm/plex/...'; resolve the
      // webpack-style '~' prefix so Vite bundles the self-hosted Plex fonts.
      { find: /^~@ibm\/plex/, replacement: path.resolve(__dirname, 'node_modules/@ibm/plex') },
    ]
  },
  build: {
    outDir: '../shree_polymer_console/public/dash',
    emptyOutDir: true,
    target: 'es2015',
  },
})
