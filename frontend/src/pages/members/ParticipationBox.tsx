// メンバーの参加状況（A-8・D-19・D-20）と最後の出席（M-4）。メンバーの詳細の中に出す。#32
// 1 年分を月ごとに 1 行の表で見せ（視線を横に動かすだけ）、年を切り替えられる。
import { Fragment, useEffect, useState } from 'react';
import { ApiFailure, NETWORK_MESSAGE } from '../../api/client';
import { getParticipation, type Member, type Participation } from '../../api/members';
import { formatDate, todayInTokyo } from '../../format';
import { isLongAbsent, LONG_ABSENCE_DAYS } from './longAbsence';

const MIN_YEAR = 2000; // サーバー（MemberService）と同じ範囲
const MAX_YEAR = 2100;

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ok'; data: Participation };

type Props = {
  member: Member;
  /** 増えたら読み直す（活動のタブから戻った時など。出欠が変わっていることがある） */
  refreshKey: number;
};

export function ParticipationBox({ member, refreshKey }: Props) {
  const [year, setYear] = useState(() => Number(todayInTokyo().slice(0, 4)));
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    // 年を続けて切り替えても、最後に選んだ年の結果だけを入れる（遅れて返った古い結果は捨てる）
    let current = true;
    setLoad({ state: 'loading' });
    getParticipation(member.id, year)
      .then((data) => current && setLoad({ state: 'ok', data }))
      .catch((e: unknown) => {
        if (current) setLoad({ state: 'error', message: e instanceof ApiFailure ? e.message : NETWORK_MESSAGE });
      });
    return () => {
      current = false;
    };
  }, [member.id, year, retry, refreshKey]);

  // 最後の出席と印は、表と同じ返事から出す（表と食い違わないように。レビューの指摘）
  const data = load.state === 'ok' ? load.data : null;
  const longAbsent = data !== null && isLongAbsent({ ...member, lastAttendedOn: data.lastAttendedOn }, data.asOf);

  return (
    <section className="box" aria-label="参加状況">
      <h3>参加状況</h3>
      {data && (
        <div className={longAbsent ? 'warn-line' : undefined}>
          最後の出席: {formatDate(data.lastAttendedOn)}
          {data.lastAttendedOn === null && '（まだありません）'}
          {longAbsent && `　${LONG_ABSENCE_DAYS} 日以上、出席していません`}
        </div>
      )}

      <div className="year-switch">
        <button type="button" className="btn" disabled={year <= MIN_YEAR} onClick={() => setYear(year - 1)} aria-label="前の年">
          ◀
        </button>
        <span>{year} 年</span>
        <button type="button" className="btn" disabled={year >= MAX_YEAR} onClick={() => setYear(year + 1)} aria-label="次の年">
          ▶
        </button>
        <button type="button" className="btn now" disabled={year === Number(todayInTokyo().slice(0, 4))} onClick={() => setYear(Number(todayInTokyo().slice(0, 4)))}>
          今年
        </button>
      </div>

      {load.state === 'loading' && <p className="gray">読み込み中…</p>}
      {load.state === 'error' && (
        <div>
          <div className="err" role="alert">
            {load.message}
          </div>
          <button type="button" className="btn" onClick={() => setRetry(retry + 1)}>
            もう一度読み込む
          </button>
        </div>
      )}
      {load.state === 'ok' && (
        <table className="participation">
          <caption className="note">出席回数／対象回数（中止と、今日から先の活動は数えません）</caption>
          {/* 12 列を 1 行に並べず、6 か月ずつ 2 段にする（見づらいという添削 B2） */}
          {/* thead は 1 つしか置けないので、見出しの行と数字の行を 1 つの tbody に交互に置く */}
          <tbody>
            {[load.data.months.slice(0, 6), load.data.months.slice(6)].map((half, i) => (
              <Fragment key={i}>
                <tr className="month-head">
                  {half.map((m) => (
                    <th key={m.month} scope="col">
                      {m.month} 月
                    </th>
                  ))}
                </tr>
                <tr>
                  {half.map((m) => (
                    <td key={m.month} className={m.target === 0 ? 'gray' : undefined}>
                      {m.target === 0 ? '—' : `${m.attended}/${m.target}`}
                    </td>
                  ))}
                </tr>
              </Fragment>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" colSpan={5}>
                {year} 年の合計
              </th>
              <td>
                <strong>
                  {load.data.attended}/{load.data.target}
                </strong>
              </td>
            </tr>
          </tfoot>
        </table>
      )}
    </section>
  );
}
