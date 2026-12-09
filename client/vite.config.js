import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          // split the react/vendor runtime so app deploys don't bust its cache;
          // function form keeps lazy chunks (mammoth, jspdf) separate
          if (id.includes('node_modules') && /[\\/](react|react-dom|react-router-dom|react-router|axios|scheduler)[\\/]/.test(id)) {
            return 'vendor';
          }
        },
      },
    },
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
        secure: false,
      },
    },
  },
})
