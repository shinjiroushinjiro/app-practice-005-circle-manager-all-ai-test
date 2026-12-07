// 年の収支（E-6・D-10）。1〜12 月の表と、年の合計。月の行を押すと、その月の収支を開く。
import type { YearBalance } from '../../api/balance';
import { formatYen } from '../../format';

/** 繰越・差額の金額。マイナスは赤（D-12）。null は「—」 */
export function Money({ value, strong = false }: { value: number | null; strong?: boolean }) {
  if (value === null) return <span className="gray">—</span>;
  const text = formatYen(Math.abs(value));
  return (
    <span className={value < 0 ? 'red' : strong ? 'strong' : undefined}>
      {value < 0 && <span aria-hidden="true">−</span>}
      {value < 0 && <span className="sr-only">マイナス </span>}
      {text}
    </span>
  );
}

type Props = { data: YearBalance; onOpenMonth: (month: string) => void };

export function YearView({ data, onOpenMonth }: Props) {
  return (
    <>
      {!data.openingRegistered && <p className="note warn">初期残高が未登録なので、繰越は出せません。収入と支出だけ見せています。</p>}
      <table className="balance-table">
        <caption className="sr-only">{data.year} 年の月ごとの収支</caption>
        <thead>
          <tr>
            <th scope="col">月</th>
            <th scope="col" className="num">前月からの繰越</th>
            <th scope="col" className="num">収入</th>
            <th scope="col" className="num">支出</th>
            <th scope="col" className="num">その月の差額</th>
            <th scope="col" className="num">翌月への繰越</th>
            <th scope="col" className="num ref-col">（参考）未払いの会費</th>
          </tr>
        </thead>
        <tbody>
          {data.months.map((m) => (
            <tr key={m.month}>
              <th scope="row">
                <button type="button" className="linklike" onClick={() => onOpenMonth(m.month)} aria-label={`${Number(m.month.slice(5))} 月の収支を開く`}>
                  {Number(m.month.slice(5))} 月
                </button>
              </th>
              <td className="num"><Money value={m.carryIn} /></td>
              <td className="num">{formatYen(m.income)}</td>
              <td className="num">{formatYen(m.expense)}</td>
              <td className="num"><Money value={m.net} /></td>
              <td className="num"><Money value={m.carryOut} strong /></td>
              <td className="num ref-col">{m.unpaidCount === 0 ? <span className="gray">—</span> : <span className="red">{m.unpaidCount} 人 {formatYen(m.unpaidAmount)}</span>}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{data.year} 年の合計</th>
            <td className="num"><Money value={data.carryIn} /></td>
            <td className="num">{formatYen(data.income)}</td>
            <td className="num">{formatYen(data.expense)}</td>
            <td className="num"><Money value={data.net} /></td>
            <td className="num"><Money value={data.carryOut} strong /></td>
            <td className="num ref-col">{data.unpaidCount === 0 ? <span className="gray">—</span> : <span className="red">{data.unpaidCount} 人 {formatYen(data.unpaidAmount)}</span>}</td>
          </tr>
        </tfoot>
      </table>
      <p className="note">差額 = 収入 − 支出。繰越 = 前月からの繰越 + 差額。会費は受け取った日の月の収入に入ります。「未払いの会費」は、その月に出席したのにまだ受け取っていない分（延べの人数）で、参考の数字です。収入・差額・繰越には入りません。</p>
    </>
  );
}
