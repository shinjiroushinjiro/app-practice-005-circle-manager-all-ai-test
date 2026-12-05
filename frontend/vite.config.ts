/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 画面の開発用サーバーの設定。
// ポートは 5173 に固定し、使用中なら別のポートに逃げずに止まる（CLAUDE.md のポートのルール）。

// 画面を、ほかのサイトの枠（iframe）の中に表示させない（クリックジャッキングへの守り。#36）。
// 悪いサイトがこの画面を透明な枠で重ね、気づかないうちに「消す」などを押させる手口を防ぐ。
// CSP は枠の決まり（frame-ancestors）だけにする。開発用サーバーの更新の仕組みが、インラインのスクリプトを使うため。
const FRAME_GUARD = {
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
};

export default defineConfig({
  plugins: [react()],
  preview: { headers: FRAME_GUARD },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    headers: FRAME_GUARD,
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
