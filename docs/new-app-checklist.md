# 新しいアプリを始める手順

## 作る前
- [ ] **公開か非公開かをユーザーに確認する**
- [ ] コミットのメールが GitHub の noreply アドレスか確かめる（`git config user.email`）

## 作った直後
- [ ] テンプレートの中身のコピーは少し遅れる。空で取り込まれたら `git pull origin main`
- [ ] `.claude/hooks/test-hooks.ps1` を動かして、失敗 0 件を確かめる
- [ ] CLAUDE.md・README の（）の所を書き換える
- [ ] マージした枝を自動で消す設定をオンにする（`gh repo edit --delete-branch-on-merge`）

## 公開するとき（作成時に公開なら、直後に）
- [ ] 履歴と Issue・PR に秘密情報・個人情報が無いか確かめる
- [ ] secret scanning・push protection
- [ ] Dependabot アラートと自動修正・非公開の脆弱性報告
- [ ] 外部の人の PR は承認してから実行
- [ ] ルールセット: main は PR 必須、削除と強制プッシュは禁止
- [ ] LICENSE を付けるか決める

非公開の無料プランでは、ルールセットが使えない。

## コードを書き始めるとき
- [ ] CI を作る。まとめのジョブ名は `check`（`if: always()` と、各ジョブの結果の確認を両方書く）
- [ ] わざと失敗させて赤くなることを確かめてから、`check` をルールセットで必須にする
- [ ] Action はコミットの SHA で固定し、`permissions: contents: read`
- [ ] `.github/dependabot.yml`
- [ ] 画面は TypeScript（strict）。型チェックも CI に入れる
- [ ] API と DB は `127.0.0.1` だけ。CLAUDE.md のポート表とフックの番号を直す
- [ ] 公開なら `SECURITY.md`
- [ ] `.env.example`（本物の値は入れない）
