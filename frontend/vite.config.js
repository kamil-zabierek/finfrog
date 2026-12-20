import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    // `npm run dev` lokalnie: API z działającego backendu
    proxy: { '/api': 'http://localhost:8000' },
  },
})
