import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    rolldownOptions: {
      input: { main: 'index.html', hud: 'hud.html' },
      output: {
        codeSplitting: {
          groups: [
            { name: 'activities', test: /[\\/]data[\\/]routes\.json/ },
            { name: 'field-data', test: /[\\/]data[\\/]field\.json/ },
            { name: 'guide-index', test: /[\\/]data[\\/](articles|videos)\.json/ },
            { name: 'phonetics', test: /[\\/]pinyin-pro[\\/]/ },
          ],
        },
      },
    },
  },
})
