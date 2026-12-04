// 画面の自動テストの前の準備（npm run e2e が最初に動かす）。#19
// 1. 普段の API が動いていたら止まる（テストが普段の DB に触れないように）
// 2. テスト専用の DB（circle_app_e2e）が無ければ作る
// 3. API を 1 つのファイル（jar）にまとめる（テストの後に確実に止められるように）
import { execFileSync } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function portInUse(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

if (await portInUse(8080)) {
  console.error('API（8080）が動いています。普段の DB を守るため、止めてから npm run e2e を動かしてください。');
  process.exit(1);
}

// 5173 で動いている画面は使い回すので、このアプリの画面かを題名で確かめる（003 など別のアプリの取り違えを防ぐ。レビューの指摘）
if (await portInUse(5173)) {
  const html = await fetch('http://127.0.0.1:5173/')
    .then((r) => r.text())
    .catch(() => '');
  if (!html.includes('<title>架空まなびサークル 運営管理</title>')) {
    console.error('5173 で別のアプリが動いています。止めてから npm run e2e を動かしてください。');
    process.exit(1);
  }
}

// DB の利用者名は、コンテナの中の値（.env から渡したもの）を使う。ここに秘密の値は書かない
const createDb =
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT 1 FROM pg_database WHERE datname = \'circle_app_e2e\'" | grep -q 1' +
  ' || createdb -U "$POSTGRES_USER" circle_app_e2e';
execFileSync('docker', ['compose', 'exec', '-T', 'db', 'sh', '-c', createDb], { cwd: root, stdio: 'inherit' });
console.log('テスト専用の DB（circle_app_e2e）を確かめました');

// Windows の .bat は cmd.exe を通して動かす（shell の設定は使わない。決まった文字だけで、外からの値は入れない）
const [cmd, args] =
  process.platform === 'win32'
    ? ['cmd.exe', ['/d', '/c', '.\\gradlew.bat', 'bootJar', '--console=plain', '-q']]
    : ['./gradlew', ['bootJar', '--console=plain', '-q']];
execFileSync(cmd, args, { cwd: path.join(root, 'backend'), stdio: 'inherit' });
console.log('API の jar を作りました');
