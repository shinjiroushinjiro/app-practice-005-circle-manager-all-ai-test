# シェルの中でファイルを書き込むコマンドを止めるフック（#52）
# 決まり: ファイルを作る・書き換えるのは Write・Edit で、1 回に 1 ファイル（self-check.md 3 章）。
# 止めるもの: sed -i・perl -pi、ファイルへのリダイレクト（> >>）、Set-Content・Add-Content・Out-File・tee など、
#             python・node・.NET でのファイル書き込み。
# 通すもの: git / gh の部分（コミットや PR の文章に書かれていることがある）、2>&1・/dev/null・$null への出力、
#           作業用フォルダー（scratchpad）への書き込み。
# 限界: 引用符の中の別のシェル（powershell -Command "..."）や、python ファイルの中の書き込みは見えない。
# このフック自体が失敗したときも、終了コード 2 で止める。
$ErrorActionPreference = 'Stop'

try {
    [Console]::InputEncoding = [System.Text.Encoding]::UTF8
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
    . "$PSScriptRoot\split-command.ps1"

    $data = [Console]::In.ReadToEnd() | ConvertFrom-Json
    $command = $data.tool_input.command
    if (-not $command) { exit 0 }

    # 2>&1 のような「出力をまとめる」指定は、ファイルに書かない。& で分けられてしまう前に取り除く
    $command = $command -replace '\d*>&\d+', ' '

    $writeCmdlets = @('set-content', 'add-content', 'out-file', 'tee-object', 'tee', 'clear-content', 'export-csv', 'export-clixml')

    foreach ($segment in (Split-Command $command)) {
        $w = @(Get-CommandWords $segment.Words)
        if ($w.Count -eq 0) { continue }
        if ($w[0] -match '(^|[\\/])(git|gh)(\.exe)?$') { continue }
        $text = $segment.Text
        if ($text -match 'scratchpad') { continue }
        $name = ($w[0] -replace '^.*[\\/]', '' -replace '\.exe$', '').ToLower()
        $reason = $null

        if ($name -in @('sed', 'perl')) {
            foreach ($x in ($w | Select-Object -Skip 1)) {
                if ($x -match '^-[A-Za-z]*i' -or $x -eq '--in-place') { $reason = "$name の -i（その場で書き換え）"; break }
            }
        }
        if (-not $reason -and $name -in $writeCmdlets) { $reason = $w[0] }
        if (-not $reason -and $text -match 'WriteAllText|WriteAllLines|WriteAllBytes|AppendAllText|AppendAllLines') {
            $reason = '.NET のファイル書き込み'
        }
        if (-not $reason -and $name -match '^(python3?|py|node)$' -and $text -match 'open\(|\.write|writeFile|appendFile|write_text') {
            $reason = "$name の中でのファイル書き込み"
        }
        if (-not $reason) {
            # 引用符の中の文字（"a > b" など）は、リダイレクトではない。外してから探す。=> と -> も除く
            $bare = $text -replace '"[^"]*"', '""' -replace "'[^']*'", "''"
            foreach ($m in [regex]::Matches($bare, '(?<![=\-])\d?>>?\s*(\S*)')) {
                $target = $m.Groups[1].Value
                if ($target -match '^&' -or $target -match '^(/dev/null|\$null|NUL)$') { continue }
                $reason = 'リダイレクト（> / >>）'
                break
            }
        }

        if ($reason) {
            [Console]::Error.WriteLine("シェルの中でのファイルの書き込みは禁止されています（$reason）。ファイルを作る・書き換えるのは Write・Edit で、1 回に 1 ファイルにしてください（self-check.md 3 章）。作業用の一時ファイルは scratchpad の中だけに作れます。")
            exit 2
        }
    }
    exit 0
} catch {
    [Console]::Error.WriteLine("block-shell-write.ps1 が失敗したため、安全のために止めました: $($_.Exception.Message)")
    exit 2
}
