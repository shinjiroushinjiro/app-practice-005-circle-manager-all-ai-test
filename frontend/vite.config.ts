/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 画面の開発用サーバーの設定。
// ポートは 5173 に固定し、使用中なら別のポートに逃げずに止まる（CLAUDE.md のポートのルール）。
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    // /api で始まる呼び出しを、API（Spring Boot）へ転送する
    proxy: {
      '/api': 'http://127.0.0.1:8080',
    },
  },
  test: {
    environment: 'node',
    // e2e/ は Playwright のテスト（npm run e2e）。Vitest では動かさない
    include: ['src/**/*.test.ts'],
  },
});
