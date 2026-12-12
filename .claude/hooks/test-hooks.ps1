# フックを試すスクリプト。コマンドは文字として渡すだけで、実行はしない。
# 使い方: powershell -NoProfile -ExecutionPolicy Bypass -File .claude/hooks/test-hooks.ps1
# フックを直したら、必ず動かす。一時フォルダに試し用のリポジトリを作り、最後に消す。
$ErrorActionPreference = 'Stop'
$base = Join-Path ([System.IO.Path]::GetTempPath()) ("hooktest-" + [guid]::NewGuid().ToString('N'))
$onMain = Join-Path $base 'on-main'
$onBranch = Join-Path $base 'on-branch'
git init -q -b main $onMain
git init -q -b feature/1-x $onBranch
$script:failed = 0

function Test-Hook($Hook, $Dir, $Want, $Command, $RawInput) {
    $json = if ($RawInput) { $RawInput } else { @{ tool_input = @{ command = $Command }; cwd = $Dir } | ConvertTo-Json -Compress }
    $ErrorActionPreference = 'SilentlyContinue'
    $json | powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot $Hook) 2>$null | Out-Null
    $got = switch ($LASTEXITCODE) { 0 { 'pass' } 2 { 'block' } default { "error($LASTEXITCODE)" } }
    $mark = 'OK'
    if ($got -ne $Want) { $mark = 'NG'; $script:failed++ }
    $shown = if ($RawInput) { "(壊れた入力) $RawInput" } else { $Command -replace "`r?`n", ' <改行> ' }
    "$mark  $Hook  want=$Want got=$got  $shown"
}

$m = 'block-main.ps1'
# main の上
Test-Hook $m $onMain block 'git commit -m a'
Test-Hook $m $onMain block 'git push'
Test-Hook $m $onMain block "git add .`ngit commit -m a"
Test-Hook $m $onMain block 'git -c core.quotepath=false commit -m a'
Test-Hook $m $onMain block 'git add . && git commit -m "a; b"'
Test-Hook $m $onMain pass 'git status'
Test-Hook $m $onMain pass 'git switch -c docs/1-x'
Test-Hook $m $onMain pass 'gh pr create --base main --body "git commit と main の話"'
# 作業ブランチの上
Test-Hook $m $onBranch pass 'git commit -m "main へ git push しない"'
Test-Hook $m $onBranch pass "git commit -m `"1 行目`ngit push origin main`""
Test-Hook $m $onBranch pass 'git push -u origin feature/1-x && gh pr create --base main'
Test-Hook $m $onBranch pass 'git push -u origin docs/2-main'
Test-Hook $m $onBranch block 'git push origin main'
Test-Hook $m $onBranch block 'git push origin "main"'
Test-Hook $m $onBranch block 'git push origin HEAD:refs/heads/main'
Test-Hook $m $onBranch block 'git push origin +main'
Test-Hook $m $onBranch block 'git push --all origin'
# 場所を移るコマンド（別のリポジトリは対象外）
Test-Hook $m $onMain pass "cd '$onBranch' && git commit -m a"
Test-Hook $m $onBranch pass "git -C '$onMain' commit -m a"
# フックが失敗したら止める
Test-Hook $m $onMain block '' 'not json'

$p = 'block-port-change.ps1'
Test-Hook $p $onBranch pass 'npm run dev'
Test-Hook $p $onBranch pass 'git commit -m "npm run dev --port 3000 は禁止"'
Test-Hook $p $onBranch block 'npm run dev -- --port 3000'
Test-Hook $p $onBranch block 'git status; npm run dev -- --port 3000'
Test-Hook $p $onBranch block '$env:PORT=3000; npm run dev'
Test-Hook $p $onBranch block 'PORT=3000 npm start'
Test-Hook $p $onBranch block '' 'not json'

$s = 'block-shell-write.ps1'
Test-Hook $s $onBranch block "sed -i 's/a/b/' x.txt"
Test-Hook $s $onBranch block 'sed -i.bak s/a/b/ x.txt'
Test-Hook $s $onBranch block 'sed --in-place s/a/b/ x.txt'
Test-Hook $s $onBranch block "perl -pi -e 's/a/b/' x.txt"
Test-Hook $s $onBranch block 'echo a >> f.md'
Test-Hook $s $onBranch block 'echo a > f.md'
Test-Hook $s $onBranch block 'echo a>f.md'
Test-Hook $s $onBranch block 'cat > f.md'
Test-Hook $s $onBranch block 'git status; echo a >> f.md'
Test-Hook $s $onBranch block 'Set-Content -Path a.txt -Value b'
Test-Hook $s $onBranch block 'Get-Content a.txt | Out-File b.txt'
Test-Hook $s $onBranch block 'ls | tee b.txt'
Test-Hook $s $onBranch block 'python -c "open(1)"'
Test-Hook $s $onBranch block '[IO.File]::WriteAllText("a","b")'
Test-Hook $s $onBranch pass 'git status'
Test-Hook $s $onBranch pass 'sed -n 1,5p README.md'
Test-Hook $s $onBranch pass 'npm run lint 2>&1 | tail -5'
Test-Hook $s $onBranch pass 'ls > /dev/null'
Test-Hook $s $onBranch pass 'dir 2>$null'
Test-Hook $s $onBranch pass 'grep -n a f.md | head'
Test-Hook $s $onBranch pass 'Get-Content a.txt | Select-Object -First 3'
Test-Hook $s $onBranch pass 'git commit -m "sed -i と >> の話"'
Test-Hook $s $onBranch pass 'gh pr create --body "a > b と sed -i"'
Test-Hook $s $onBranch pass "git commit -m `"`$(cat <<'EOF'`nline > x`nEOF`n)`""
Test-Hook $s $onBranch pass 'echo a > C:\temp\scratchpad\x.txt'
Test-Hook $s $onBranch block '' 'not json'

$h = 'block-personal-path.ps1'
# 試す文字は、つなげて作る（このファイル自身が、止める対象にならないように）
$homePath = 'C:\Us' + 'ers\kakuu\memo.txt'
function New-PushRepo($Name, $Line) {
    $repo = Join-Path $base $Name
    git init -q -b feature/1-x $repo
    $git = @('-C', $repo, '-c', 'user.name=kakuu', '-c', 'user.email=kakuu@example.invalid')
    [IO.File]::WriteAllText((Join-Path $repo 'a.md'), "first`n")
    git @git add a.md
    git @git commit -q -m first
    git @git update-ref refs/remotes/origin/main HEAD
    [IO.File]::WriteAllText((Join-Path $repo 'b.md'), "$Line`n")
    git @git add b.md
    git @git commit -q -m second
    return $repo
}
$dirty = New-PushRepo 'push-dirty' "場所: $homePath"
$clean = New-PushRepo 'push-clean' '場所: C:\Users\… は伏せ字'
Test-Hook $h $dirty block 'git push -u origin feature/1-x'
Test-Hook $h $clean pass 'git push -u origin feature/1-x'
Test-Hook $h $clean block "gh pr create --title a --body `"場所は $homePath`""
Test-Hook $h $clean pass 'gh pr create --title a --body "ふつうの本文"'
$body = Join-Path $base 'body.md'
[IO.File]::WriteAllText($body, "場所は $homePath")
Test-Hook $h $clean block "gh issue create --title a --body-file '$body'"
Test-Hook $h $clean block "gh issue create --title a --body=`"場所は $homePath`""
Test-Hook $h $clean block "gh issue create --title a --body-file='$body'"
Test-Hook $h $onBranch block "git -C '$dirty' push origin feature/1-x"
# 今いない枝にあるコミットも調べる
git -C $dirty switch -q -c other origin/main
Test-Hook $h $dirty block 'git push origin feature/1-x'
# このフックのファイル自身を送っても、止まらない
$self = New-PushRepo 'push-self' 'x'
Copy-Item -LiteralPath (Join-Path $PSScriptRoot $h) -Destination (Join-Path $self 'hook.ps1')
git -C $self add hook.ps1
git -C $self -c user.name=kakuu -c user.email=kakuu@example.invalid commit -q -m hook
Test-Hook $h $self pass 'git push -u origin feature/1-x'
Test-Hook $h $clean block '' 'not json'

Remove-Item -LiteralPath $base -Recurse -Force
"失敗: $script:failed 件"
if ($script:failed -gt 0) { exit 1 }
