# コマンドの文字列を、1 つ 1 つのコマンドに分ける（フックから読み込んで使う）
# ; & | 改行 ( ) { } で区切る。引用符（' "）の中は区切らない。
# 返すもの: Text（元の文字）と Words（引用符を外した単語の並び）を持つ物の一覧
function Split-Command([string]$Command, [bool]$UseQuotes = $true) {
    $segments = New-Object System.Collections.ArrayList
    $words = New-Object System.Collections.ArrayList
    $word = New-Object System.Text.StringBuilder
    $text = New-Object System.Text.StringBuilder
    $quote = $null

    $endWord = {
        if ($word.Length -gt 0) { [void]$words.Add($word.ToString()); [void]$word.Clear() }
    }
    $endSegment = {
        . $endWord
        if ($words.Count -gt 0) {
            [void]$segments.Add([pscustomobject]@{ Text = $text.ToString().Trim(); Words = @($words.ToArray()) })
        }
        $words.Clear()
        [void]$text.Clear()
    }

    for ($i = 0; $i -lt $Command.Length; $i++) {
        $c = [string]$Command[$i]
        $next = if ($i + 1 -lt $Command.Length) { [string]$Command[$i + 1] } else { '' }
        if ($quote) {
            [void]$text.Append($c)
            if ($quote -eq '"' -and ($c -eq '\' -or $c -eq '`') -and $next -eq '"') {
                [void]$word.Append($next); [void]$text.Append($next); $i++
            } elseif ($c -eq $quote) {
                $quote = $null
            } else {
                [void]$word.Append($c)
            }
        } elseif ($UseQuotes -and ($c -eq '"' -or $c -eq "'")) {
            $quote = $c
            [void]$text.Append($c)
        } elseif (($c -eq '\' -or $c -eq '`') -and ($next -eq "`n" -or $next -eq "`r")) {
            # 行の終わりの \ や ` は「次の行へ続く」
            . $endWord
            $i++
            if ($next -eq "`r" -and $i + 1 -lt $Command.Length -and $Command[$i + 1] -eq "`n") { $i++ }
            [void]$text.Append(' ')
        } elseif (";&|`n`r(){}".Contains($c)) {
            . $endSegment
        } elseif ($c -eq ' ' -or $c -eq "`t") {
            . $endWord
            [void]$text.Append($c)
        } else {
            [void]$word.Append($c)
            [void]$text.Append($c)
        }
    }
    # 引用符が閉じていないときは、引用符を無視して分け直す（見落とさない側にする）
    if ($quote) { return Split-Command $Command $false }
    . $endSegment
    return $segments.ToArray()
}

# 単語の並びから、先頭の「環境変数の指定」や then などを飛ばして、コマンド本体を返す
function Get-CommandWords($Words) {
    $i = 0
    while ($i -lt $Words.Count -and ($Words[$i] -match '^[A-Za-z_]\w*=' -or $Words[$i] -match '^(then|do|else|!|time)$')) { $i++ }
    if ($i -ge $Words.Count) { return @() }
    return @($Words[$i..($Words.Count - 1)])
}
