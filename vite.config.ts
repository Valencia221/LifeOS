import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**'] }, // si no, choca con los archivos que cargo tiene abiertos
  },
  envPrefix: ['VITE_', 'TAURI_'],
  build: {
    target: ['chrome123', 'safari17.5'], // mínimo para light-dark(), linear() y @starting-style
    minify: !process.env.TAURI_DEBUG ? 'esbuild' : false,
    sourcemap: !!process.env.TAURI_DEBUG,
  },
});
