// 収支の画面（要件定義書 2.8・5 章、screen-design.md の収支のタブ）。#85
// 月のカード（繰越・収入・支出・差額・翌月への繰越）、支出の一覧と登録、区分ごとの内訳、初期残高、年の収支。
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  categoryLabel,
  changeOpening,
  createExpense,
  deleteExpense,
  getExpenses,
  getMonthBalance,
  getOpening,
  getYearBalance,
  registerOpening,
  updateExpense,
  type Expense,
  type MonthBalance,
  type OpeningBalance,
  type YearBalance,
} from '../../api/balance';
import { ApiFailure, NETWORK_MESSAGE } from '../../api/client';
import { awayMessage } from '../../components/awayMessage';
import { FailureBar } from '../../components/FailureBar';
import { formatDay, formatMonth, formatYen, monthOf, shiftMonth, todayInTokyo } from '../../format';
import { ExpenseForm, type ExpenseDraft } from './ExpenseForm';
import { OpeningPanel, type OpeningDraft } from './OpeningPanel';
import {
  parseExpenseAmount,
  parseOpeningAmount,
  validateMemo,
  validateSpentOn,
  validateStartMonth,
} from './validate';
import { Money, YearView } from './YearView';

type Bar = { message: string; reload?: boolean };

/** 1 か月ぶんの読み込み結果（3 つを同じ時に読んで、食い違わないようにする） */
type MonthData = { month: string; balance: MonthBalance; expenses: Expense[]; opening: OpeningBalance };

/** 会場の「経費に入れる」から来た合図（E-2）。n は同じ予約をもう一度押した時も動くため */
export type ExpensePrefill = { reservationId: number; spentOn: string; amount: number; memo: string; n: number };

type Props = {
  active: boolean;
  prefill?: ExpensePrefill | null;
  /** 書きかけの入力があるか（この画面が書き込む） */
  dirtyRef?: { current: boolean };
};

export function BalancePage({ active, prefill = null, dirtyRef }: Props) {
  const [view, setView] = useState<'month' | 'year'>('month');
  const [month, setMonth] = useState(() => monthOf(todayInTokyo()));
  const [year, setYear] = useState(() => Number(todayInTokyo().slice(0, 4)));
  const [data, setData] = useState<MonthData | null>(null);
  const [yearData, setYearData] = useState<YearBalance | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [bar, setBar] = useState<Bar | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<ExpenseDraft | null>(null);
  const [openingDraft, setOpeningDraft] = useState<OpeningDraft | null>(null);

  // 最後に始めた読み込みの結果だけを入れる（月の切り替えと保存の後の読み直しが重なっても、食い違わない）
  const viewRef = useRef({ view, month, year });
  const seq = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++seq.current;
    const now = viewRef.current;
    try {
      if (now.view === 'month') {
        const [balance, expenses, opening] = await Promise.all([
          getMonthBalance(now.month),
          getExpenses(now.month),
          getOpening(),
        ]);
        if (mine !== seq.current) return;
        setData({ month: now.month, balance, expenses, opening });
      } else {
        const fresh = await getYearBalance(now.year);
        if (mine !== seq.current) return;
        setYearData(fresh);
      }
      setLoadError(null);
    } catch (e) {
      if (mine !== seq.current) return;
      setLoadError(e instanceof ApiFailure ? e.message : NETWORK_MESSAGE);
    }
  }, []);

  useEffect(() => {
    viewRef.current = { view, month, year };
    void reload();
  }, [view, month, year, reload]);

  // ほかのタブから戻った時に読み直す（会費の記録で、収入が変わっていることがある）
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) void reload();
    wasActive.current = active;
  }, [active, reload]);

  const hasDraft = draft !== null || openingDraft !== null;
  // 書きかけがあるかを、App に伝える（会場の「経費に入れる」で、タブを移る前に確かめるため）
  useEffect(() => {
    if (dirtyRef) dirtyRef.current = hasDraft;
  }, [hasDraft, dirtyRef]);

  // 返事を待つ間に「経費に入れる」で別の欄が開いたかを、見分ける（#149）
  const prefillSeq = useRef(0);

  // 会場の「経費に入れる」から来た時: 利用日の月を開き、日付・区分（施設利用料）・金額が入った登録の欄を開く（E-2）。
  // 書きかけの確認は、App がタブを移る前に済ませている
  useEffect(() => {
    if (!prefill) return;
    prefillSeq.current++;
    setOpeningDraft(null);
    setBar(null);
    setDone(null);
    setLoadError(null);
    const m = monthOf(prefill.spentOn);
    if (viewRef.current.view !== 'month' || viewRef.current.month !== m) {
      setData(null);
      setView('month');
      setMonth(m);
    }
    setDraft({
      id: null,
      reservationId: prefill.reservationId,
      version: 0,
      spentOn: prefill.spentOn,
      category: 'FACILITY',
      amountText: String(prefill.amount),
      memo: prefill.memo,
      errors: {},
    });
    // 合図（prefill）が変わった時だけ動かす
  }, [prefill]);

  /** 書きかけがあれば確かめてから、見ている月・年を変える */
  function leave(change: () => void) {
    if (hasDraft && !window.confirm('書きかけの入力があります。やめて移りますか？')) return;
    setDraft(null);
    setOpeningDraft(null);
    setBar(null);
    setDone(null);
    setLoadError(null);
    change();
  }

  function moveMonth(next: string) {
    leave(() => {
      setData(null);
      setMonth(next);
    });
  }

  function moveYear(next: number) {
    leave(() => {
      setYearData(null);
      setYear(next);
    });
  }

  function switchView(next: 'month' | 'year') {
    if (next === view) return;
    // 前に読んだ表を捨てる（切り替えた先で、保存の前の古い数が一瞬でも見えないように）
    leave(() => {
      setData(null);
      setYearData(null);
      setView(next);
    });
  }

  /** 送っている間はボタンを押せなくする（2 度押しを防ぐ） */
  async function run(what: string, task: () => Promise<void>, onValidation?: (fields: Readonly<Record<string, string>>) => boolean) {
    if (busy) return;
    setBusy(true);
    setDone(null);
    const view = prefillSeq.current;
    try {
      await task();
    } catch (e) {
      if (prefillSeq.current !== view) {
        // 後から開いた欄には、理由を出さない
        setBar({ message: awayMessage(e, what) });
        void reload();
      } else if (!(e instanceof ApiFailure)) setBar({ message: NETWORK_MESSAGE });
      else if (e.kind === 'validation' && onValidation?.(e.fieldErrors)) {
        // 欄ごとの理由を出した
      } else {
        // 他の画面で変わった・消された・決まりに合わない: 読み直せば正しい表になる
        setBar({ message: e.message, reload: e.kind === 'stale' || e.kind === 'rule' || e.kind === 'notFound' });
      }
    } finally {
      setBusy(false);
    }
  }

  // ---- 経費 ----

  function startAdd() {
    if (!data) return;
    const today = todayInTokyo();
    setDraft({
      id: null,
      reservationId: null,
      version: 0,
      spentOn: monthOf(today) === data.month ? today : `${data.month}-01`,
      category: 'MATERIAL',
      amountText: '',
      memo: '',
      errors: {},
    });
    setBar(null);
    setDone(null);
  }

  function startEdit(x: Expense) {
    setDraft({
      id: x.id,
      reservationId: null, // 直す時は、予約とのひも付きは変えない
      version: x.version,
      spentOn: x.spentOn,
      category: x.category,
      amountText: String(x.amount),
      memo: x.memo,
      errors: {},
    });
    setBar(null);
    setDone(null);
  }

  function saveExpense() {
    if (!draft || !data) return;
    const amount = parseExpenseAmount(draft.amountText);
    const errors = {
      spentOn: validateSpentOn(draft.spentOn, data.opening.startMonth) ?? undefined,
      amount: typeof amount === 'string' ? amount : undefined,
      memo: validateMemo(draft.memo) ?? undefined,
    };
    if (errors.spentOn || errors.amount || errors.memo) {
      setDraft({ ...draft, errors });
      return;
    }
    if (typeof amount === 'string') return;
    const input = { spentOn: draft.spentOn, category: draft.category, amount, memo: draft.memo.trim() };
    const editing = draft.id;
    const view = prefillSeq.current;
    void run(
      `${formatDay(input.spentOn)} の経費 ${formatYen(amount)}`,
      async () => {
        if (editing === null) {
          try {
            await createExpense(input, draft.reservationId ?? undefined);
          } catch (e) {
            // 同じ予約の経費が、もう入っている（D-57）。キャンセル料などで 2 件目が正しいこともあるので、確かめれば入れる
            // 後から別の欄が開いていたら、確認は出さずに「入らなかった」と知らせる（何の確認か分からなくなる。#149）
            if (!(e instanceof ApiFailure) || e.kind !== 'duplicate' || prefillSeq.current !== view) throw e;
            if (!window.confirm(`${e.message}\nもう 1 件入れますか？`)) return;
            await createExpense(input, draft.reservationId ?? undefined, true);
          }
        } else {
          await updateExpense(editing, input, draft.version);
        }
        // 後から開いた欄は、閉じない。見ている月も変えない。保存できたことは、日付つきで知らせる
        if (prefillSeq.current !== view) {
          setDone(`${formatDay(input.spentOn)} の経費 ${formatYen(amount)} を${editing === null ? '足しました' : '直しました'}`);
          return reload();
        }
        setDraft(null);
        setBar(null);
        setDone(editing === null ? `経費 ${formatYen(amount)} を足しました` : `経費を直しました（${formatYen(amount)}）`);
        // 別の月の日付で保存したら、その月へ移って見せる（保存したのに見えない、を防ぐ）
        if (monthOf(input.spentOn) !== viewRef.current.month) {
          setData(null);
          setMonth(monthOf(input.spentOn));
        } else {
          await reload();
        }
      },
      (fields) => {
        // 区分は選ぶだけの欄で、欄の下に出す場所が無い。区分の断りは、上の赤い帯に出す
        const next = { spentOn: fields.spentOn, amount: fields.amount, memo: fields.memo };
        if (!next.spentOn && !next.amount && !next.memo) return false;
        setDraft((d) => (d ? { ...d, errors: next } : d));
        return true;
      },
    );
  }

  function removeExpense(x: Expense) {
    if (!window.confirm(`${formatDay(x.spentOn)} ${categoryLabel(x.category)} ${formatYen(x.amount)} の経費を消します。収支に反映されます。よろしいですか？`)) return;
    void run(`${formatDay(x.spentOn)} の経費 ${formatYen(x.amount)} を消す操作`, async () => {
      await deleteExpense(x.id);
      setDraft((d) => (d?.id === x.id ? null : d));
      setBar(null);
      setDone('経費を消しました');
      await reload();
    });
  }

  // ---- 初期残高 ----

  function startOpening(opening: OpeningBalance) {
    setOpeningDraft({
      startMonth: opening.startMonth ?? monthOf(todayInTokyo()),
      amountText: opening.amount === null ? '' : String(opening.amount),
      errors: {},
    });
    setBar(null);
    setDone(null);
  }

  function saveOpening(opening: OpeningBalance) {
    if (!openingDraft) return;
    const amount = parseOpeningAmount(openingDraft.amountText);
    const errors = {
      startMonth: validateStartMonth(openingDraft.startMonth) ?? undefined,
      amount: typeof amount === 'string' ? amount : undefined,
    };
    if (errors.startMonth || errors.amount || typeof amount === 'string') {
      setOpeningDraft({ ...openingDraft, errors });
      return;
    }
    if (
      opening.registered &&
      !window.confirm('初期残高を直すと、すべての月の繰越が変わります。直しますか？')
    ) {
      return;
    }
    const start = openingDraft.startMonth;
    void run(
      '初期残高',
      async () => {
        if (opening.registered && opening.version !== null) await changeOpening(start, amount, opening.version);
        else await registerOpening(start, amount);
        setOpeningDraft(null);
        setBar(null);
        setDone(`初期残高を ${formatMonth(start)}から ${formatYen(amount)} にしました`);
        await reload();
      },
      (fields) => {
        if (!fields.startMonth && !fields.amount) return false;
        setOpeningDraft((d) => (d ? { ...d, errors: { startMonth: fields.startMonth, amount: fields.amount } } : d));
        return true;
      },
    );
  }

  function onBarReload() {
    void run('収支', async () => {
      setDraft(null);
      setOpeningDraft(null); // 古い版のまま、もう一度保存しないように
      setBar(null);
      await reload();
    });
  }

  const thisMonth = monthOf(todayInTokyo());
  const thisYear = Number(todayInTokyo().slice(0, 4));

  return (
    <section className="right" aria-label="収支">
      {bar && (
        <FailureBar message={bar.message} actionLabel={bar.reload ? '読み直す' : undefined} onAction={onBarReload} disabled={busy} />
      )}

      <div className="fee-head">
        <div className="year-switch">
          {view === 'month' ? (
            <>
              <button type="button" className="btn" disabled={busy || month <= '2000-01'} aria-label="前の月" onClick={() => moveMonth(shiftMonth(month, -1))}>
                ◀
              </button>
              <h2 style={{ margin: 0 }}>{formatMonth(month)}の収支</h2>
              <button type="button" className="btn" disabled={busy || month >= '2100-12'} aria-label="次の月" onClick={() => moveMonth(shiftMonth(month, 1))}>
                ▶
              </button>
              {month !== thisMonth && (
                <button type="button" className="btn quiet" disabled={busy} onClick={() => moveMonth(thisMonth)}>
                  今月へ
                </button>
              )}
            </>
          ) : (
            <>
              <button type="button" className="btn" disabled={busy || year <= 2000} aria-label="前の年" onClick={() => moveYear(year - 1)}>
                ◀
              </button>
              <h2 style={{ margin: 0 }}>{year} 年の収支</h2>
              <button type="button" className="btn" disabled={busy || year >= 2100} aria-label="次の年" onClick={() => moveYear(year + 1)}>
                ▶
              </button>
              {year !== thisYear && (
                <button type="button" className="btn quiet" disabled={busy} onClick={() => moveYear(thisYear)}>
                  今年へ
                </button>
              )}
            </>
          )}
        </div>
        <div>
          {view === 'month' ? (
            <button type="button" className="btn" disabled={busy} onClick={() => switchView('year')}>
              年の収支（1〜12 月）
            </button>
          ) : (
            <button type="button" className="btn" disabled={busy} onClick={() => switchView('month')}>
              月の収支へ
            </button>
          )}
        </div>
      </div>

      {done && <p className="ok" role="status">{done}</p>}

      {loadError ? (
        <div>
          <div className="err" role="alert">
            {loadError}
          </div>
          <button type="button" className="btn" onClick={() => void reload()}>
            もう一度読み込む
          </button>
        </div>
      ) : view === 'year' ? (
        !yearData || yearData.year !== year ? (
          <p className="gray">読み込み中…</p>
        ) : (
          <YearView
            data={yearData}
            onOpenMonth={(m) =>
              leave(() => {
                setData(null);
                setMonth(m);
                setView('month');
              })
            }
          />
        )
      ) : !data || data.month !== month ? (
        <p className="gray">読み込み中…</p>
      ) : (
        <MonthView
          data={data}
          draft={draft}
          openingDraft={openingDraft}
          busy={busy}
          onStartAdd={startAdd}
          onStartEdit={startEdit}
          onRemove={removeExpense}
          onChangeDraft={(patch) => setDraft((d) => (d ? { ...d, ...patch } : d))}
          onSaveExpense={saveExpense}
          onCancelExpense={() => setDraft(null)}
          onStartOpening={() => startOpening(data.opening)}
          onChangeOpening={(patch) => setOpeningDraft((d) => (d ? { ...d, ...patch } : d))}
          onSaveOpening={() => saveOpening(data.opening)}
          onCancelOpening={() => setOpeningDraft(null)}
        />
      )}
    </section>
  );
}

type MonthProps = {
  data: MonthData;
  draft: ExpenseDraft | null;
  openingDraft: OpeningDraft | null;
  busy: boolean;
  onStartAdd: () => void;
  onStartEdit: (x: Expense) => void;
  onRemove: (x: Expense) => void;
  onChangeDraft: (patch: Partial<ExpenseDraft>) => void;
  onSaveExpense: () => void;
  onCancelExpense: () => void;
  onStartOpening: () => void;
  onChangeOpening: (patch: Partial<OpeningDraft>) => void;
  onSaveOpening: () => void;
  onCancelOpening: () => void;
};

function MonthView(p: MonthProps) {
  const { balance: b, expenses, opening } = p.data;
  const beforeStart = opening.registered && b.carryIn === null; // 初期残高の月より前の月
  return (
    <>
      <div className="opening-line">
        <OpeningPanel
          opening={opening}
          draft={p.openingDraft}
          busy={p.busy}
          onStart={p.onStartOpening}
          onChange={p.onChangeOpening}
          onSave={p.onSaveOpening}
          onCancel={p.onCancelOpening}
        />
      </div>
      {!opening.registered && (
        <p className="note warn">初期残高を登録してください。登録するまで、繰越は出せません（0 円として計算はしません）。</p>
      )}
      {beforeStart && opening.startMonth && (
        <p className="note warn">この月は、初期残高の月（{formatMonth(opening.startMonth)}）より前なので、繰越は出せません。</p>
      )}
      <div className="cards">
        <div className="card">
          前月からの繰越
          <b><Money value={b.carryIn} /></b>
        </div>
        <div className="card">
          収入（受け取り済みの会費）
          <b>{formatYen(b.income)}</b>
        </div>
        <div className="card">
          支出
          <b>{formatYen(b.expense)}</b>
        </div>
        <div className="card">
          その月の差額
          <b><Money value={b.net} /></b>
        </div>
        <div className="card strong-card">
          翌月への繰越
          <b><Money value={b.carryOut} strong /></b>
        </div>
      </div>
      <p className="unpaid-line" role="group" aria-label="まだ受け取っていない会費">
        まだ受け取っていない会費（未払い）:{' '}
        <b className={b.unpaidCount > 0 ? 'red' : undefined}>
          {b.unpaidCount} 人 ＝ {formatYen(b.unpaidAmount)}
        </b>
        <span className="gray">　（{formatMonth(b.month)}に出席した人の分。参考の数字で、収入・差額・繰越には入りません。受け取ると、受け取った日の月の収入に入ります）</span>
      </p>
      <div className="grid2">
        <section className="box" aria-label="支出の一覧">
          <h3>支出の一覧</h3>
          {expenses.length === 0 ? (
            <p className="gray">この月の経費はまだありません。</p>
          ) : (
            <table className="expense-table">
              <thead>
                <tr>
                  <th scope="col">日付</th>
                  <th scope="col">区分</th>
                  <th scope="col" className="num">金額</th>
                  <th scope="col">メモ</th>
                  <th scope="col"><span className="sr-only">操作</span></th>
                </tr>
              </thead>
              <tbody>
                {expenses.map((x) => (
                  <tr key={x.id}>
                    <td>{formatDay(x.spentOn)}</td>
                    <td>{categoryLabel(x.category)}</td>
                    <td className="num">{x.amount.toLocaleString('ja-JP')}</td>
                    <td>
                      {x.memo}
                      {typeof x.reservationId === 'number' && <span className="gray">{x.memo ? '　' : ''}（会場の予約から）</span>}
                    </td>
                    <td className="actions">
                      <button
                        type="button"
                        className="btn"
                        disabled={p.busy}
                        aria-label={`${formatDay(x.spentOn)} ${categoryLabel(x.category)} ${formatYen(x.amount)} の経費を直す`}
                        onClick={() => p.onStartEdit(x)}
                      >
                        直す
                      </button>{' '}
                      <button
                        type="button"
                        className="btn danger"
                        disabled={p.busy}
                        aria-label={`${formatDay(x.spentOn)} ${categoryLabel(x.category)} ${formatYen(x.amount)} の経費を消す`}
                        onClick={() => p.onRemove(x)}
                      >
                        消す
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {p.draft ? (
            <ExpenseForm draft={p.draft} busy={p.busy} onChange={p.onChangeDraft} onSave={p.onSaveExpense} onCancel={p.onCancelExpense} />
          ) : (
            <p>
              <button type="button" className="btn main" disabled={p.busy} onClick={p.onStartAdd}>
                ＋ 経費を足す
              </button>
            </p>
          )}
        </section>
        <section className="box" aria-label="区分ごとの内訳">
          <h3>区分ごとの内訳</h3>
          <table className="expense-table">
            <tbody>
              <tr>
                <th scope="row">月会費（収入）</th>
                <td className="num">{b.income.toLocaleString('ja-JP')}</td>
              </tr>
              {b.expenseByCategory.map((c) => (
                <tr key={c.category}>
                  <th scope="row">{categoryLabel(c.category)}（支出）</th>
                  <td className="num">{c.amount.toLocaleString('ja-JP')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note">差額 = 収入 − 支出。繰越 = 前月からの繰越 + 差額。会費は受け取った日の月の収入に入ります。</p>
        </section>
      </div>
    </>
  );
}
