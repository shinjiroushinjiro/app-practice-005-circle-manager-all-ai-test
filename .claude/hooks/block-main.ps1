# main ブランチの上での git commit / git push と、main への直接プッシュを止めるフック
# Claude Code がコマンドを実行する前に呼ばれる。終了コード 2 で止めると、理由が Claude に伝わる。
# このフック自体が失敗したときも、終了コード 2 で止める（失敗したまま通さない）。
$ErrorActionPreference = 'Stop'

function Stop-Command([string]$Message) {
    [Console]::Error.WriteLine($Message)
    exit 2
}

# git -C などで書かれた場所を、実際のフォルダに直す。読み取れないときは元の場所（安全側）
function Resolve-Folder([string]$Base, [string]$Path) {
    $t = $Path -replace '^(~|\$HOME|\$env:USERPROFILE)(?=$|[\\/])', ($env:USERPROFILE -replace '\\', '/')
    $t = $t -replace '^/([a-zA-Z])(?=/|$)', '$1:'
    try {
        if (-not [System.IO.Path]::IsPathRooted($t)) { $t = Join-Path $Base $t }
        if (Test-Path -LiteralPath $t -PathType Container) { return $t }
    } catch { }
    return $Base
}

# リポジトリの場所と今のブランチ（git リポジトリでなければ空）
function Get-GitText([string]$Folder, [string[]]$Arguments) {
    $ErrorActionPreference = 'SilentlyContinue'
    return (& git -C $Folder @Arguments 2>$null)
}

try {
    [Console]::InputEncoding = [System.Text.Encoding]::UTF8
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
    . "$PSScriptRoot\split-command.ps1"

    $data = [Console]::In.ReadToEnd() | ConvertFrom-Json
    $command = $data.tool_input.command
    if (-not $command) { exit 0 }

    $startDir = $data.cwd
    if (-not $startDir) { $startDir = (Get-Location).Path }
    $projectRoot = Get-GitText $startDir @('rev-parse', '--show-toplevel')
    $dir = $startDir

    foreach ($segment in (Split-Command $command)) {
        $w = @(Get-CommandWords $segment.Words)
        if ($w.Count -eq 0) { continue }

        # cd で場所が変わったら覚えておく
        if ($w[0] -match '^(cd|pushd|Set-Location|sl)$') {
            $path = $w | Select-Object -Skip 1 | Where-Object { $_ -notmatch '^-' } | Select-Object -First 1
            if ($path) { $dir = Resolve-Folder $dir $path }
            continue
        }
        if ($w[0] -notmatch '(^|[\\/])git(\.exe)?$') { continue }

        # git の直後のオプション（-C 場所、-c 設定 など）を読み飛ばして、サブコマンドを探す
        $target = $dir
        $i = 1
        while ($i -lt $w.Count -and $w[$i].StartsWith('-')) {
            if ($w[$i] -ceq '-C' -and $i + 1 -lt $w.Count) { $target = Resolve-Folder $target $w[$i + 1]; $i += 2 }
            elseif ($w[$i] -cmatch '^(-c|--git-dir|--work-tree|--namespace)$') { $i += 2 }
            else { $i += 1 }
        }
        if ($i -ge $w.Count) { continue }
        $sub = $w[$i]
        if ($sub -ne 'commit' -and $sub -ne 'push') { continue }

        # 守る対象は、このプロジェクトのリポジトリだけ
        $targetRoot = Get-GitText $target @('rev-parse', '--show-toplevel')
        if ($projectRoot -and $targetRoot -and ($projectRoot -ine $targetRoot)) { continue }

        if ($sub -eq 'push') {
            $rest = @($w | Select-Object -Skip ($i + 1))
            $toMain = $rest | Where-Object { $_ -match '^\+?([^:]*:)?(refs/heads/)?main$' -or $_ -match '^--(all|mirror)$' }
            if ($toMain) {
                Stop-Command 'main へ直接プッシュすることは禁止されています。作業ブランチをプッシュして PR を作ってください（CLAUDE.md 参照）。'
            }
        }

        if ((Get-GitText $target @('branch', '--show-current')) -eq 'main') {
            Stop-Command 'main ブランチの上で commit / push することは禁止されています。Issue を作り、作業ブランチに切り替えてください。ブランチを作るコマンドと commit のコマンドは分けます（CLAUDE.md 参照）。'
        }
    }
    exit 0
} catch {
    Stop-Command "block-main.ps1 が失敗したため、安全のために止めました: $($_.Exception.Message)"
}
