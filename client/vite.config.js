
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          // Gộp biểu tượng dùng chung, tránh tải một tệp cho mỗi biểu tượng.
          groups: [{
            name: 'icons',
            test: /node_modules[\\/]lucide-react[\\/]/,
            minShareCount: 2,
            includeDependenciesRecursively: false,
          }],
        },
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
  ],
})
