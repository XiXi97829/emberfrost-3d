import { defineConfig } from 'vite';

// 前端由 Vite 提供；/ws 代理到本地权威联机服务器（npm run dev:online）
export default defineConfig({
  server: {
    port: 5173,
    host: '127.0.0.1',
    proxy: {
      '/ws': {
        target: 'ws://127.0.0.1:8787',
        ws: true,
      },
    },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1600,
  },
});
