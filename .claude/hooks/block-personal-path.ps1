# GitHub へ出る前に、手元のユーザーフォルダーの場所（名前が入るパス）が混じっていないか確かめるフック。
# git push: まだ送っていないコミット（どの枝でも。メッセージと、足した行）を調べる。gh の pr・issue・release: 題名と本文を調べる。
# 止められない書き方もある: gh api で直接書く、ブラウザーから書く、変数に入れて渡す。
# 終了コード 2 で止める。このフック自体が失敗したときも止める。見つけた値は表示しない。
# このファイルは BOM 付きの UTF-8 で保存する（無いと、Windows PowerShell が日本語を読み違えて動かない）。
$ErrorActionPreference = 'Stop'

function Stop-Command([string]$Message) {
    [Console]::Error.WriteLine($Message)
    exit 2
}

# ドライブ名かスラッシュ＋1 文字の後に、Users と名前が続く形。「C:\Users\…」「C:\Users\<名前>」などの伏せ字は通す
$pattern = '([A-Za-z]:|(?<![\w.])/[a-z])[\\/]+Users[\\/]+(?!Public\b)[^\\/\s<>"''`…*%$（）]+'

function Get-GitLines([string]$Folder, [string[]]$Arguments) {
    $ErrorActionPreference = 'SilentlyContinue'
    return @(& git -C $Folder -c core.quotepath=false @Arguments 2>$null)
}

try {
    [Console]::InputEncoding = [System.Text.Encoding]::UTF8
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
    . "$PSScriptRoot\split-command.ps1"

    $data = [Console]::In.ReadToEnd() | ConvertFrom-Json
    $command = $data.tool_input.command
    if (-not $command) { exit 0 }
    $dir = $data.cwd
    if (-not $dir) { $dir = (Get-Location).Path }

    foreach ($segment in (Split-Command $command)) {
        $w = @(Get-CommandWords $segment.Words)
        if ($w.Count -eq 0) { continue }

        if ($w[0] -match '^(cd|pushd|Set-Location|sl)$') {
            $path = $w | Select-Object -Skip 1 | Where-Object { $_ -notmatch '^-' } | Select-Object -First 1
            if ($path) {
                $t = $path -replace '^/([a-zA-Z])(?=/|$)', '$1:'
                if (-not [System.IO.Path]::IsPathRooted($t)) { $t = Join-Path $dir $t }
                if (Test-Path -LiteralPath $t -PathType Container) { $dir = $t }
            }
            continue
        }

        if ($w[0] -match '(^|[\\/])git(\.exe)?$' -and $w -ccontains 'push') {
            $repo = $dir
            $c = [array]::IndexOf([string[]]$w, '-C')
            if ($c -ge 0 -and $c + 1 -lt $w.Count) {
                $t = $w[$c + 1] -replace '^/([a-zA-Z])(?=/|$)', '$1:'
                if (-not [System.IO.Path]::IsPathRooted($t)) { $t = Join-Path $dir $t }
                if (Test-Path -LiteralPath $t -PathType Container) { $repo = $t }
            }
            # どのリモートにも無いコミット全部（今の枝でない枝を送る時も漏らさない）
            $range = @('HEAD', '--branches', '--not', '--remotes')
            if ((Get-GitLines $repo (@('log', '--format=%B') + $range)) -match $pattern) {
                Stop-Command 'コミットのメッセージに、ユーザーフォルダーの場所が入っています。公開する前に直してください（値は表示しません）。'
            }
            $file = ''
            $found = New-Object System.Collections.Generic.HashSet[string]
            foreach ($line in (Get-GitLines $repo (@('log', '-p', '--no-color', '--format=') + $range))) {
                if ($line.StartsWith('+++ ')) { $file = $line.Substring(4) -replace '^b/', ''; continue }
                if ($line.StartsWith('+') -and $line -match $pattern) { [void]$found.Add($file) }
            }
            if ($found.Count -gt 0) {
                Stop-Command "送るコミットに、ユーザーフォルダーの場所が入っています: $($found -join '、')。直してから送ってください（値は表示しません。コミット済みの行は、履歴からも外す必要があります）。"
            }
        }

        if ($w[0] -match '(^|[\\/])gh(\.exe)?$' -and $w.Count -ge 3 -and $w[1] -match '^(pr|issue|release)$' -and $w[2] -match '^(create|edit|comment)$') {
            # --body=… の形は、名前と値の 2 つに分けてから調べる
            $opts = @(foreach ($word in $w) { if ($word -cmatch '^(--[a-z-]+)=([\s\S]*)$') { $Matches[1]; $Matches[2] } else { $word } })
            # --fill は、コミットの文が本文になる
            if ($opts -cmatch '^--fill' -and ((Get-GitLines $dir @('log', '--format=%B', 'origin/main..HEAD')) -match $pattern)) {
                Stop-Command 'コミットのメッセージに、ユーザーフォルダーの場所が入っていて、本文に使われます（値は表示しません）。'
            }
            for ($i = 3; $i -lt $opts.Count - 1; $i++) {
                $value = $null
                if ($opts[$i] -cmatch '^(--title|-t|--body|-b|--notes|-n)$') { $value = $opts[$i + 1] }
                elseif ($opts[$i] -cmatch '^(--body-file|--notes-file|-F)$') {
                    $f = $opts[$i + 1] -replace '^/([a-zA-Z])(?=/|$)', '$1:'
                    if (-not [System.IO.Path]::IsPathRooted($f)) { $f = Join-Path $dir $f }
                    $value = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)
                }
                if ($value -and $value -match $pattern) {
                    Stop-Command 'GitHub に載せる題名か本文に、ユーザーフォルダーの場所が入っています。直してください（値は表示しません）。'
                }
            }
        }
    }
    exit 0
} catch {
    Stop-Command "block-personal-path.ps1 が失敗したため、安全のために止めました: $($_.Exception.Message)"
}
