// 上のタブ 5 つ（screen-design.md の案 2）。今動くのは活動・メンバー・会費で、ほかは機能の PR で足す。
// タブを切り替えても、書きかけの内容が消えないように、どのタブも隠すだけにする。
// どのタブでも、上に「気をつけること」の帯を出す（H-2、#41）。
import { useRef, useState, type KeyboardEvent } from 'react';
import { NoticeBar } from './components/NoticeBar';
import { BalancePage, type ExpensePrefill } from './pages/balance/BalancePage';
import { ActivitiesPage } from './pages/activities/ActivitiesPage';
import { FeesPage } from './pages/fees/FeesPage';
import { MembersPage } from './pages/members/MembersPage';
import { VenuePage } from './pages/venue/VenuePage';

const TABS = ['活動', 'メンバー', '会費', '会場', '収支'] as const;
type Tab = (typeof TABS)[number];

export function App() {
  // 最初に開くのは活動のタブ（H-1）
  const [tab, setTab] = useState<Tab>('活動');
  // 「気をつけること」から会費のタブのその月へ移る合図。n は同じ月をもう一度押した時も移るため
  const [feeJump, setFeeJump] = useState<{ month: string; n: number } | null>(null);
  // 「気をつけること」から活動のタブのその活動へ移る合図（同じ活動をもう一度押した時も移るため n を持つ）
  const [activityJump, setActivityJump] = useState<{ id: number; n: number } | null>(null);
  // 活動の詳細の「会場の箱」から会場のタブのその予約へ移る合図
  const [venueJump, setVenueJump] = useState<{ activityId: number; n: number } | null>(null);
  const [expenseJump, setExpenseJump] = useState<ExpensePrefill | null>(null);
  // 収支のタブに書きかけがあるか（収支のタブが書き込む）
  const balanceDirty = useRef(false);
  // 活動のタブに書きかけがあるか（活動のタブが書き込む）
  const activitiesDirty = useRef(false);

  // 左右の矢印（端では反対の端へ）・Home・End でタブを切り替え、その場所へ入力の位置も動かす
  function moveByKey(e: KeyboardEvent<HTMLDivElement>) {
    const at = TABS.indexOf(tab);
    const next =
      e.key === 'ArrowRight'
        ? (at + 1) % TABS.length
        : e.key === 'ArrowLeft'
          ? (at + TABS.length - 1) % TABS.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? TABS.length - 1
              : -1;
    const target = TABS[next];
    if (!target) return;
    e.preventDefault();
    setTab(target);
    document.getElementById(`tab-${target}`)?.focus();
  }

  return (
    <>
      <header>
        <h1>架空まなびサークル 運営管理</h1>
        <div role="tablist" aria-label="画面の切り替え" onKeyDown={moveByKey}>
          {TABS.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              id={`tab-${t}`}
              aria-selected={t === tab}
              aria-controls={`panel-${t}`}
              // 選んでいるタブだけ Tab キーで止まる。ほかのタブへは矢印キーで移る（タブの標準の操作）
              tabIndex={t === tab ? 0 : -1}
              onClick={() => setTab(t)}
            >
              {t}
            </button>
          ))}
        </div>
      </header>
      <NoticeBar
        tab={tab}
        onOpenFees={(month) => {
          setTab('会費');
          setFeeJump((j) => ({ month, n: (j?.n ?? 0) + 1 }));
        }}
        onOpenActivity={(id) => {
          // 書きかけがあれば、タブを切り替える前に確かめる（やめた時に、見ていたタブに残るため）
          if (activitiesDirty.current && !window.confirm('保存していない変更があります。捨てて移りますか？')) return;
          setTab('活動');
          setActivityJump((j) => ({ id, n: (j?.n ?? 0) + 1 }));
        }}
        onOpenVenue={(activityId) => {
          if (activitiesDirty.current && !window.confirm('保存していない変更があります。捨てて移りますか？')) return;
          setTab('会場');
          setVenueJump((j) => ({ activityId, n: (j?.n ?? 0) + 1 }));
        }}
      />
      <main>
        {TABS.map((t) => (
          <div key={t} role="tabpanel" id={`panel-${t}`} aria-labelledby={`tab-${t}`} hidden={t !== tab}>
            {t === '活動' ? (
              <ActivitiesPage
                active={tab === '活動'}
                jump={activityJump}
                dirtyRef={activitiesDirty}
                onOpenVenue={(activityId) => {
                  if (activitiesDirty.current && !window.confirm('保存していない変更があります。捨てて移りますか？')) return;
                  setTab('会場');
                  setVenueJump((j) => ({ activityId, n: (j?.n ?? 0) + 1 }));
                }}
              />
            ) : t === 'メンバー' ? (
              <MembersPage active={tab === 'メンバー'} />
            ) : t === '会費' ? (
              <FeesPage active={tab === '会費'} jump={feeJump} />
            ) : t === '会場' ? (
              <VenuePage
                active={tab === '会場'}
                jump={venueJump}
                onAddExpense={(r) => {
                  // 収支のタブに書きかけがあれば、タブを移る前に確かめる（やめた時に、見ていたタブに残るため）
                  if (balanceDirty.current && !window.confirm('収支のタブに書きかけの入力があります。捨てて、この予約を経費に入れますか？')) return;
                  setTab('収支');
                  setExpenseJump((j) => ({
                    reservationId: r.id,
                    spentOn: r.reservedOn,
                    amount: r.fee,
                    memo: `${r.activityTitle}（${r.roomName}）`,
                    n: (j?.n ?? 0) + 1,
                  }));
                }}
              />
            ) : t === '収支' ? (
              <BalancePage active={tab === '収支'} prefill={expenseJump} dirtyRef={balanceDirty} />
            ) : (
              <p className="soon">「{t}」は準備中です（段階 1〜3 の順に作ります）。</p>
            )}
          </div>
        ))}
      </main>
    </>
  );
}
