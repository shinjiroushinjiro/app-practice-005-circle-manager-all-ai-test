// 返事を待つ間に別の物へ移っていた時に、失敗を知らせる文（#145・#149）。移った先の失敗に見えないように「前に開いていた欄」と書く。
import { ApiFailure, NETWORK_MESSAGE } from '../api/client';

/** what は、どの記録の操作か（人の名前、日付と題名など。#151） */
export function awayMessage(error: unknown, what: string): string {
  // 通信の失敗は、保存できたかどうかが分からない（返事だけが届かないことがある）
  if (!(error instanceof ApiFailure) || error.kind === 'network') {
    return `前に開いていた欄で送った操作は、できたかどうか分かりません（${what}）。一覧で確かめてください。`;
  }
  return `前に開いていた欄の操作は、できませんでした（${what}）。${error.message || NETWORK_MESSAGE}`;
}
