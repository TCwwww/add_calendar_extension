import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  publicDir: 'extension/public',     // copy to dist/ unchanged
  build: {
    outDir: 'extension/dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        popup: 'src/ui/popup.tsx',
        options: 'src/ui/options.tsx',
        content: 'src/content.ts',
        sw: 'src/sw.ts',
        client: 'src/client.ts'
      },
      output: {
        // Keep code-splitting for pages/SW; rely on content_scripts type: module
        entryFileNames: (chunk) => {
          const map: Record<string,string> = {
            popup: 'popup.js',
            options: 'options.js',
            content: 'content.js',
            sw: 'sw.js',
            client: 'client.js'
          };
          return map[chunk.name] || '[name].js';
        },
        chunkFileNames: 'chunks/[name].js',
        assetFileNames: 'assets/[name][extname]'
      }
    }
  }
});
