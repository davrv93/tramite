import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    // El proxy usa el nombre del servicio Docker internamente
    proxy: {
      '/api': {
        target: 'http://backend:8000',
        changeOrigin: true,
        secure: false,
      }
    },
    // Hot reload dentro de Docker
    watch: {
      usePolling: true,
      interval: 500,
    }
  }
})
