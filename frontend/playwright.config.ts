// 画面の自動テスト（Playwright）の設定。#19
// 安全の決まり（2026-12-04 にユーザーと決めた。必ず守る）:
// - ブラウザーは PC の Edge を、毎回使い捨ての空のプロファイルで使う。いつものプロファイル（パスワード・ログイン中のサイト）は使わない。
//   launchPersistentContext・userDataDir・プロファイルの指定は、使わない。
// - テスト中のページは 127.0.0.1 以外につながせない（e2e/fixtures.ts）。
// - API はテスト専用の DB（circle_app_e2e）につなぐ（application-e2e.properties）。普段の API が動いていたら始めない（e2e/prepare.mjs）。
import { defineConfig } from '@playwright/test';

const APP = 'http://127.0.0.1:5173';

export default defineConfig({
  testDir: 'e2e',
  // CI では test.only を禁止する（消し忘れると 1 件だけ動いて緑になるため）
  forbidOnly: Boolean(process.env.CI),
  // DB を 1 つ共有するので、1 つずつ順に動かす
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: APP,
    channel: 'msedge',
    headless: true,
    acceptDownloads: false,
    serviceWorkers: 'block',
    screenshot: 'only-on-failure',
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
  },
  webServer: [
    {
      // テスト専用の DB につなぐ API。普段の API を使い回さない（reuseExistingServer: false）
      command: 'java -jar build/libs/backend-0.0.1.jar --spring.profiles.active=e2e',
      cwd: '../backend',
      url: 'http://127.0.0.1:8080/api/members',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      // 画面は中継するだけで記録を持たないので、動いていれば使い回す
      command: 'npm run dev',
      url: APP,
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
});
