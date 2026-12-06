// API を呼ぶ共通の所。断りの理由を、画面が出し分けられる形（ApiFailure）にそろえる（要件定義書 5.1）。

export type FailureKind =
  | 'network' // 通信が切れた・サーバーが止まっている
  | 'stale' // 他の画面で変わった（版の番号が合わない）
  | 'notFound' // 見つからない（他の画面で消された可能性）
  | 'validation' // 入力の間違い
  | 'rule' // 決まりに合わない操作（例: 退会した人を戻す）
  | 'duplicate' // 同じ予約の経費が、もう入っている（確かめれば入れられる。D-57）
  | 'server'; // サーバーの思わぬ失敗

export class ApiFailure extends Error {
  readonly kind: FailureKind;
  readonly fieldErrors: Readonly<Record<string, string>>;

  constructor(kind: FailureKind, message: string, fieldErrors: Record<string, string> = {}) {
    super(message);
    this.name = 'ApiFailure';
    this.kind = kind;
    this.fieldErrors = fieldErrors;
  }
}

export const NETWORK_MESSAGE = 'サーバーにつながりませんでした。サーバーが動いているか確かめてください。入力した内容は残っています。';

const KIND_BY_CODE: Record<string, FailureKind> = {
  STALE: 'stale',
  NOT_FOUND: 'notFound',
  VALIDATION: 'validation',
  RULE: 'rule',
  DUPLICATE_EXPENSE: 'duplicate',
  // 中身が大きすぎる（413）・大きさが分からない（411）。理由の文を帯に出す（#36 のレビュー）
  TOO_LARGE: 'rule',
  LENGTH_REQUIRED: 'rule',
};

type ApiErrorBody = { code?: unknown; message?: unknown; fieldErrors?: unknown };

/** 断られた応答を ApiFailure にする。API の形でない応答（中継のエラーなど）は、つながらなかった扱い */
export function toFailure(status: number, body: unknown): ApiFailure {
  const b = (typeof body === 'object' && body !== null ? body : {}) as ApiErrorBody;
  const code = typeof b.code === 'string' ? b.code : '';
  const message = typeof b.message === 'string' ? b.message : '';
  if (!code || !message) {
    // API の形でない 5xx は、画面の開発用サーバーが API につながらなかったとき（API が止まっている）
    return status >= 500
      ? new ApiFailure('network', NETWORK_MESSAGE)
      : new ApiFailure('server', `思わぬ応答でした（${status}）。もう一度試してください。`);
  }
  const fieldErrors: Record<string, string> = {};
  if (typeof b.fieldErrors === 'object' && b.fieldErrors !== null) {
    for (const [k, v] of Object.entries(b.fieldErrors)) {
      if (typeof v === 'string') fieldErrors[k] = v;
    }
  }
  return new ApiFailure(KIND_BY_CODE[code] ?? 'server', message, fieldErrors);
}

// 書き込み（GET 以外）が成功したら知らせる。「気をつけること」の帯（H-2）が、どの画面で保存しても読み直すため（#41）
// 通信が途中で切れた時も知らせる（サーバーでは保存できていて、返事だけが届かなかったことがある。読み直すだけなので害は無い）
const dataEvents = new EventTarget();
const DATA_CHANGED = 'data-changed';

/** 書き込みが成功するたびに呼ばれる。戻り値を呼ぶと、知らせを止める */
export function onDataChanged(listener: () => void): () => void {
  dataEvents.addEventListener(DATA_CHANGED, listener);
  return () => dataEvents.removeEventListener(DATA_CHANGED, listener);
}

/** API を呼ぶ。成功なら中身（204 なら undefined）、失敗なら ApiFailure を投げる */
export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const changed = () => {
    if (method !== 'GET') dataEvents.dispatchEvent(new Event(DATA_CHANGED));
  };
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    changed();
    throw new ApiFailure('network', NETWORK_MESSAGE);
  }
  if (res.status === 204) {
    changed();
    return undefined as T;
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const failure = toFailure(res.status, data);
    if (failure.kind === 'network') changed(); // 中継が返事を返せなかった（保存できたか分からない）
    throw failure;
  }
  changed();
  return data as T;
}
