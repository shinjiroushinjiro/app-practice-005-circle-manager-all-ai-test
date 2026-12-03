# サーバーを決められたポート以外で起動するコマンドを止めるフック
# 決められたポート: 画面（Vite）5173、API（Spring Boot）8080、DB（PostgreSQL）5432
# 使用中のときは、使っているプロセスを止めてから決められたポートで起動する（CLAUDE.md 参照）。
# このフック自体が失敗したときも、終了コード 2 で止める。
$ErrorActionPreference = 'Stop'

try {
    [Console]::InputEncoding = [System.Text.Encoding]::UTF8
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
    . "$PSScriptRoot\split-command.ps1"

    $data = [Console]::In.ReadToEnd() | ConvertFrom-Json
    $command = $data.tool_input.command
    if (-not $command) { exit 0 }

    # git / gh の部分は対象外（コミットや PR の文章に、起動コマンドが書かれていることがある）
    $texts = foreach ($segment in (Split-Command $command)) {
        $w = @(Get-CommandWords $segment.Words)
        if ($w.Count -gt 0 -and $w[0] -match '(^|[\\/])(git|gh)(\.exe)?$') { continue }
        $segment.Text
    }
    $rest = @($texts) -join ' ; '

    # サーバーを起動するコマンドでなければ何もしない
    if ($rest -notmatch '(npm\s+(run\s+)?(dev|start|preview)|npx\s+vite|\bvite\b|bootRun|gradlew|java\s+.*-jar|docker\s+(compose|run))') { exit 0 }

    # ポートを変える指定（--port / server.port / PORT 環境変数 / strictPort を外す など）があれば止める
    $patterns = @(
        '--port\b',
        '--strictPort[=\s]+false',
        'server\.port',
        'SERVER_PORT',
        '(\$env:|\b)PORT\s*=',
        'docker\s+run\b.*\s-p\s'
    )
    foreach ($p in $patterns) {
        if ($rest -match $p) {
            [Console]::Error.WriteLine('決められたポート以外での起動は禁止されています（画面 5173・API 8080・DB 5432）。ポートが使用中なら、使っているプロセスを確認して止めてから、決められたポートで起動してください（CLAUDE.md 参照）。')
            exit 2
        }
    }
    exit 0
} catch {
    [Console]::Error.WriteLine("block-port-change.ps1 が失敗したため、安全のために止めました: $($_.Exception.Message)")
    exit 2
}
