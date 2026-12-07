# セキュリティレビュー 第 13 回: 添削 12 件の対応の後

日付: 2026-12-07 ／ 対象: 第 11 回の後の変更（#105〜#118）。方法: 変更の差分を読み、危ない書き方を検索した（攻撃の実行はしていない）。

## 結果: 報告する脆弱性 0 件

| 見た所 | 結果 |
|---|---|
| API の変更 | 新しい入口（URL）なし。変えたのは、未払いの金額の計算（`FeeService`・`SummaryService`・`Notices`）だけ。SQL の組み立て・`nativeQuery` の追加なし。金額は `(long) 人数 × 月会費` で、桁あふれしない |
| 画面の変更 | `dangerouslySetInnerHTML`・`innerHTML`・`eval`・`localStorage`・`document.cookie`・`VITE_`・`fetch` の追加なし。なぞる操作は、画面の中だけで動く（通信は、これまでの「空きの取得」と保存だけ） |
| 設定・依存 | `package.json`・`build.gradle`・`.github`・`.claude`・`docker-compose` の変更なし。`npm audit` は 0 件 |
| 秘密情報 | 追跡中のファイルに、`.env.example`（ダミー値）以外の秘密の形の物なし。`C:\Users\…` のパスなし |
| 表示する文字 | 団体名・理由・題名は、React の文字としてそのまま出す（HTML として読まない） |

## 確認していないこと
- 履歴全体の再検索（第 10 回の後の追加コミットだけ見た）。
- API を普段の設定で起動した確認、攻撃の実行。
