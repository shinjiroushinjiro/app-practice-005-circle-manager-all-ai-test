// 上のタブ 5 つ（screen-design.md の案 2）。今動くのは活動・メンバー・会費で、ほかは機能の PR で足す。
// タブを切り替えても、書きかけの内容が消えないように、どのタブも隠すだけにする。
import { useState } from 'react';
import { ActivitiesPage } from './pages/activities/ActivitiesPage';
import { FeesPage } from './pages/fees/FeesPage';
import { MembersPage } from './pages/members/MembersPage';

const TABS = ['活動', 'メンバー', '会費', '会場', '収支'] as const;
type Tab = (typeof TABS)[number];

export function App() {
  // 最初に開くのは活動のタブ（H-1）
  const [tab, setTab] = useState<Tab>('活動');

  return (
    <>
      <header>
        <h1>架空まなびサークル 運営管理</h1>
        <nav role="tablist" aria-label="画面の切り替え">
          {TABS.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              id={`tab-${t}`}
              aria-selected={t === tab}
              aria-controls={`panel-${t}`}
              onClick={() => setTab(t)}
            >
              {t}
            </button>
          ))}
        </nav>
      </header>
      <main>
        {TABS.map((t) => (
          <div key={t} role="tabpanel" id={`panel-${t}`} aria-labelledby={`tab-${t}`} hidden={t !== tab}>
            {t === '活動' ? (
              <ActivitiesPage active={tab === '活動'} />
            ) : t === 'メンバー' ? (
              <MembersPage active={tab === 'メンバー'} />
            ) : t === '会費' ? (
              <FeesPage active={tab === '会費'} />
            ) : (
              <p className="soon">「{t}」は準備中です（段階 1〜3 の順に作ります）。</p>
            )}
          </div>
        ))}
      </main>
    </>
  );
}
