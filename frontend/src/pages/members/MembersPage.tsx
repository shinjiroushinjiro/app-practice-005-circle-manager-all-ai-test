// メンバーの画面（要件定義書 2.2・5 章、screen-design.md の案 2）。#19
// 左に一覧、右に詳細と編集。別のページに移らず、同じ画面の右側で直す。
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiFailure, NETWORK_MESSAGE } from '../../api/client';
import {
  STATUS_LABEL,
  changeMemberStatus,
  createMember,
  deleteMember,
  getMember,
  listMembers,
  updateMember,
  type Member,
  type MemberInput,
  type MemberStatus,
} from '../../api/members';
import { awayMessage } from '../../components/awayMessage';
import { DirtyNote, saveClass } from '../../components/DirtyNote';
import { FailureBar } from '../../components/FailureBar';
import { formatDate, todayInTokyo } from '../../format';
import { isLongAbsent, LONG_ABSENCE_DAYS } from './longAbsence';
import { ParticipationBox } from './ParticipationBox';
import { PaymentHistoryBox } from './PaymentHistoryBox';
import { MEMO_MAX, NAME_MAX, normalizeMember, validateMember, type MemberFieldErrors } from './validate';

type Selection = { mode: 'none' } | { mode: 'new' } | { mode: 'edit'; member: Member };

/** 右側の上の赤い帯。action は帯のボタン（読み直す など） */
type Bar = { message: string; action?: 'reloadMember' | 'reloadList' };

const emptyForm = (): MemberInput => ({ name: '', joinedOn: todayInTokyo(), memo: '' });
const formOf = (m: Member): MemberInput => ({ name: m.name, joinedOn: m.joinedOn, memo: m.memo });

function sameForm(a: MemberInput, b: MemberInput): boolean {
  return a.name === b.name && a.joinedOn === b.joinedOn && a.memo === b.memo;
}

export function MembersPage({ active }: { active: boolean }) {
  const [includeLeft, setIncludeLeft] = useState(false);
  const [members, setMembers] = useState<Member[] | null>(null);
  // 一覧を読んだ日。「長く休んでいる」印は、この日で決める（開いたまま 0 時を過ぎても、最後の出席とずれない）
  const [listDay, setListDay] = useState(todayInTokyo);
  const [refreshKey, setRefreshKey] = useState(0);
  const [listError, setListError] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection>({ mode: 'none' });
  const [form, setForm] = useState<MemberInput>(emptyForm);
  const [fieldErrors, setFieldErrors] = useState<MemberFieldErrors>({});
  const [bar, setBar] = useState<Bar | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const dirty =
    selection.mode === 'new'
      ? !sameForm(form, { ...emptyForm(), joinedOn: form.joinedOn }) // 入会日の初期値だけなら、まだ何も書いていない
      : selection.mode === 'edit' && !sameForm(form, formOf(selection.member));

  // 一覧の読み込みは、いつ始めても「今の」チェックの値を使い、最後に始めた分の結果だけを入れる
  // （保存の後の読み直しと、チェックの切り替えが重なっても、一覧とチェックが食い違わないように。レビューの指摘）
  const includeLeftRef = useRef(includeLeft);
  const listSeq = useRef(0);

  const reloadList = useCallback(async () => {
    const seq = ++listSeq.current;
    try {
      const data = await listMembers(includeLeftRef.current);
      if (seq !== listSeq.current) return; // 後から始めた読み込みがある
      setMembers(data);
      setListDay(todayInTokyo());
      setListError(null);
    } catch (e) {
      if (seq !== listSeq.current) return;
      setListError(e instanceof ApiFailure ? e.message : NETWORK_MESSAGE);
    }
  }, []);

  useEffect(() => {
    // 開いた時と「退会も見せる」を変えた時に読み直す
    includeLeftRef.current = includeLeft;
    void reloadList();
  }, [includeLeft, reloadList]);

  // 活動のタブから戻った時: 一覧と参加状況を読み直す（欠席・中止で、最後の出席が変わっていることがある。レビューの指摘）
  // 会費の支払いの履歴も同じ合図で読み直す（会費・活動のタブで記録されていることがある。#40）
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) {
      void reloadList();
      setRefreshKey((k) => k + 1);
    }
    wasActive.current = active;
  }, [active, reloadList]);

  // 保存していない変更があるまま、タブやウィンドウを閉じようとしたら止める
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  /** 保存していない変更を捨ててよいか聞く（間違える前に気づける） */
  function okToLeave(): boolean {
    return !dirty || window.confirm('保存していない変更があります。捨てて移りますか？');
  }

  // 返事を待つ間に別の人へ移ったかを、見分ける（#149）。移るたびに増やす
  const viewSeq = useRef(0);
  const latest = useRef({ selection, dirty });
  latest.current = { selection, dirty };

  function open(next: Selection) {
    viewSeq.current++;
    setSelection(next);
    setForm(next.mode === 'edit' ? formOf(next.member) : emptyForm());
    setFieldErrors({});
    setBar(null);
    setDone(null);
  }

  /** 失敗を、帯か欄の近くに出す。入力した内容は消さない */
  function showFailure(e: unknown) {
    if (!(e instanceof ApiFailure)) {
      setBar({ message: NETWORK_MESSAGE });
      return;
    }
    // 欄の近くに出せる理由（名前・入会日・メモ）があるときだけ、欄に出す。ほかは帯に出す（何も出ないのを防ぐ）
    const formFields: string[] = ['name', 'joinedOn', 'memo'];
    if (e.kind === 'validation' && Object.keys(e.fieldErrors).some((k) => formFields.includes(k))) {
      setFieldErrors(e.fieldErrors);
      return;
    }
    if (e.kind === 'stale') setBar({ message: e.message, action: 'reloadMember' });
    else if (e.kind === 'notFound') setBar({ message: e.message, action: 'reloadList' });
    else setBar({ message: e.message });
  }

  /**
   * 返事の前に別の人へ移っていた時: 画面は戻さない。
   * 同じ人を開き直していた時だけ（書きかけが無ければ）、返ってきた内容に新しくする
   */
  async function repliedAway(saved: Member) {
    const { selection: now, dirty: writing } = latest.current;
    if (!writing && now.mode === 'edit' && now.member.id === saved.id) {
      setSelection({ mode: 'edit', member: saved });
      setForm(formOf(saved));
    }
    await reloadList();
  }

  /** 送っている間はボタンを押せなくする（2 度押しを防ぐ）。task の stayed() は、送った時と同じ人を開いたままか。sends は、読むだけなら false */
  async function run(task: (stayed: () => boolean) => Promise<void>, sends = true) {
    if (busy) return;
    setBusy(true);
    setDone(null);
    const view = viewSeq.current;
    const what = selection.mode === 'edit' ? selection.member.name : form.name.trim();
    const stayed = () => viewSeq.current === view;
    try {
      await task(stayed);
    } catch (e) {
      if (stayed()) showFailure(e);
      else if (sends) {
        setBar({ message: awayMessage(e, what) });
        void reloadList();
      }
    } finally {
      setBusy(false);
    }
  }

  function save() {
    const errors = validateMember(form);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    const input = normalizeMember(form);
    void run(async (stayed) => {
      const saved =
        selection.mode === 'edit'
          ? await updateMember(selection.member.id, selection.member.version, input)
          : await createMember(input);
      if (!stayed()) return repliedAway(saved);
      setSelection({ mode: 'edit', member: saved });
      setForm(formOf(saved));
      setBar(null);
      setDone(selection.mode === 'edit' ? '保存しました' : '追加しました');
      await reloadList();
    });
  }

  function changeStatus(member: Member, next: MemberStatus) {
    if (
      next === 'LEFT' &&
      !window.confirm(`${member.name} さんを退会にします。元に戻せません。過去の出欠と会費の記録は残ります。`)
    ) {
      return;
    }
    void run(async (stayed) => {
      const saved = await changeMemberStatus(member.id, member.version, next);
      if (!stayed()) return repliedAway(saved);
      // 編集中でまだ保存していない欄（form）は、そのまま残る
      setSelection({ mode: 'edit', member: saved });
      setBar(null);
      setDone(`${STATUS_LABEL[next]}にしました`);
      await reloadList();
    });
  }

  function remove(member: Member) {
    if (
      !window.confirm(
        `${member.name} さんの登録を消します。元に戻せません。\n登録の間違いのときだけ使ってください（やめた人は「退会にする」）。`,
      )
    ) {
      return;
    }
    void run(async (stayed) => {
      await deleteMember(member.id, member.version);
      // 別の人へ移っていたら、そのまま。消した人を開き直していた時は閉じる
      const now = latest.current.selection;
      if (stayed() || (now.mode === 'edit' && now.member.id === member.id)) {
        open({ mode: 'none' });
        setDone('消しました');
      }
      await reloadList();
    });
  }

  function onBarAction() {
    if (!bar?.action) return;
    if (bar.action === 'reloadList') {
      void run(async () => {
        open({ mode: 'none' });
        await reloadList();
      });
      return;
    }
    if (selection.mode !== 'edit') return;
    const id = selection.member.id;
    void run(async (stayed) => {
      // 読み直すと、この画面で書いた内容は新しい内容に置きかわる（押す前の文で伝えている）
      const fresh = await getMember(id);
      if (!stayed()) return;
      open({ mode: 'edit', member: fresh });
      await reloadList();
    }, false);
  }

  return (
    <div className="cols">
      <section className="left" aria-label="メンバーの一覧">
        <div className="left-head">
          メンバー
          <button type="button" className="btn main" disabled={busy} onClick={() => okToLeave() && open({ mode: 'new' })}>
            ＋ 追加
          </button>
        </div>
        <div className="filter">
          <label style={{ display: 'inline', marginTop: 0 }}>
            <input type="checkbox" checked={includeLeft} onChange={(e) => setIncludeLeft(e.target.checked)} /> 退会した人も見せる
          </label>
          <div className="note">
            <span className="warn-cell">長く欠席</span>（ピンクの行） = 在籍で {LONG_ABSENCE_DAYS} 日以上、出席していない人
          </div>
          <div className="note">
            <span className="paused-key">黄色の行</span> = 休止中の人
          </div>
        </div>
        <MemberList
          members={members}
          today={listDay}
          listError={listError}
          selectedId={selection.mode === 'edit' ? selection.member.id : null}
          onSelect={(m) => okToLeave() && open({ mode: 'edit', member: m })}
          onRetry={() => void reloadList()}
        />
      </section>

      <section className={selection.mode === 'new' ? 'right fit' : 'right'} aria-label="メンバーの詳細">
        {bar && (
          <FailureBar
            message={bar.action === 'reloadMember' ? `${bar.message}（読み直すと、この画面で書いた内容は消えます）` : bar.message}
            actionLabel={bar.action === 'reloadMember' ? '読み直す' : bar.action === 'reloadList' ? '一覧を読み直す' : undefined}
            onAction={onBarAction}
            disabled={busy}
          />
        )}
        {selection.mode === 'none' ? (
          <div className="empty">
            {done && <p>{done}</p>}
            {members?.length === 0 ? (
              <>
                <p>メンバーはまだいません。</p>
                <button type="button" className="btn main" disabled={busy} onClick={() => open({ mode: 'new' })}>
                  ＋ メンバーを追加
                </button>
              </>
            ) : (
              <p>左の一覧からメンバーを選ぶか、「＋ 追加」を押してください。</p>
            )}
          </div>
        ) : (
          <>
            {/* 書きかけの間は、入力欄の上に出し続ける（確認の窓の前に気づけるように。添削 A4） */}
            <div className={selection.mode === 'new' ? 'title-row' : 'title-row note-only'}>
              {/* 選んだ人の名前は、下の「名前」の欄と重なるので、画面には出さない（読み上げの見出しは残す。D-70） */}
              <h2 className={selection.mode === 'new' ? 'detail-title' : 'sr-only'}>
                {selection.mode === 'new' ? 'メンバーを追加' : selection.member.name}
              </h2>
              <DirtyNote dirty={dirty} />
            </div>
            <MemberForm
              form={form}
              errors={fieldErrors}
              disabled={busy}
              onChange={(f) => {
                setForm(f);
                setDone(null);
              }}
            />
            <div className="actions">
              <button type="button" className={saveClass(dirty)} disabled={busy || !dirty} onClick={save}>
                {selection.mode === 'new' ? '追加する' : '保存'}
              </button>
              {busy && <span className="gray">送っています…</span>}
              {done && !busy && <span className="ok" role="status">{done}</span>}
            </div>
            {selection.mode === 'edit' && <ParticipationBox key={selection.member.id} member={selection.member} refreshKey={refreshKey} />}
            {selection.mode === 'edit' && (
              <PaymentHistoryBox key={`pay-${selection.member.id}`} member={selection.member} refreshKey={refreshKey} />
            )}
            {selection.mode === 'edit' && (
              <StatusBox member={selection.member} busy={busy} onChange={changeStatus} onDelete={remove} />
            )}
          </>
        )}
      </section>
    </div>
  );
}

type ListProps = {
  members: Member[] | null;
  today: string;
  listError: string | null;
  selectedId: number | null;
  onSelect: (m: Member) => void;
  onRetry: () => void;
};

function MemberList({ members, today, listError, selectedId, onSelect, onRetry }: ListProps) {
  if (listError) {
    return (
      <div style={{ padding: 10 }}>
        <div className="err" role="alert">
          {listError}
        </div>
        <button type="button" className="btn" onClick={onRetry}>
          もう一度読み込む
        </button>
      </div>
    );
  }
  if (members === null) return <p className="gray" style={{ padding: 10 }}>読み込み中…</p>;
  if (members.length === 0) return <p className="gray" style={{ padding: 10 }}>まだいません</p>;
  return (
    <>
      <div className="row-head" aria-hidden="true">
        <span>名前</span>
        <span>状態</span>
        <span>最後の出席</span>
      </div>
      <ul className="rows">
        {members.map((m) => (
          <li key={m.id}>
            <button
              type="button"
              className={m.status === 'PAUSED' ? 'row paused' : isLongAbsent(m, today) ? 'row long-absent' : 'row'}
              aria-current={m.id === selectedId}
              onClick={() => onSelect(m)}
            >
              <span className={m.status === 'LEFT' ? 'gray' : ''}>
                {m.name}
                {/* 「長く欠席」は文字つきの札（橙の枠）。休止の行の黄色と、色の意味が重ならないようにする（添削 A6） */}
                {isLongAbsent(m, today) && (
                  <span className="warn-cell">
                    長く欠席<span className="sr-only">（{LONG_ABSENCE_DAYS} 日以上、出席していません）</span>
                  </span>
                )}
              </span>
              <span className={m.status === 'ACTIVE' ? '' : 'gray'}>{STATUS_LABEL[m.status]}</span>
              <span className="gray">{formatDate(m.lastAttendedOn)}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

type FormProps = {
  form: MemberInput;
  errors: MemberFieldErrors;
  disabled: boolean;
  onChange: (f: MemberInput) => void;
};

function MemberForm({ form, errors, disabled, onChange }: FormProps) {
  return (
    <div>
      <label htmlFor="member-name">名前（必須、{NAME_MAX} 文字まで）</label>
      <input
        id="member-name"
        className="name"
        value={form.name}
        disabled={disabled}
        aria-invalid={Boolean(errors.name)}
        aria-describedby={errors.name ? 'member-name-err' : undefined}
        onChange={(e) => onChange({ ...form, name: e.target.value })}
      />
      {errors.name && <div id="member-name-err" className="err">{errors.name}</div>}

      <label htmlFor="member-joined">入会日（必須。この日以降の活動が対象になります）</label>
      <input
        id="member-joined"
        type="date"
        value={form.joinedOn}
        disabled={disabled}
        aria-invalid={Boolean(errors.joinedOn)}
        aria-describedby={errors.joinedOn ? 'member-joined-err' : undefined}
        onChange={(e) => onChange({ ...form, joinedOn: e.target.value })}
      />
      {errors.joinedOn && <div id="member-joined-err" className="err">{errors.joinedOn}</div>}

      <label htmlFor="member-memo">メモ（入会の理由・目的・目標、休止・退会の経緯など）</label>
      <textarea
        id="member-memo"
        value={form.memo}
        disabled={disabled}
        aria-invalid={Boolean(errors.memo)}
        aria-describedby={errors.memo ? 'member-memo-err' : undefined}
        onChange={(e) => onChange({ ...form, memo: e.target.value })}
      />
      <div className={form.memo.length > MEMO_MAX ? 'count red' : 'count'}>
        {form.memo.length.toLocaleString('ja-JP')} / {MEMO_MAX.toLocaleString('ja-JP')} 文字
      </div>
      {errors.memo && <div id="member-memo-err" className="err">{errors.memo}</div>}
    </div>
  );
}

type StatusProps = {
  member: Member;
  busy: boolean;
  onChange: (m: Member, next: MemberStatus) => void;
  onDelete: (m: Member) => void;
};

function StatusBox({ member, busy, onChange, onDelete }: StatusProps) {
  return (
    <>
      <div className="box">
        <h3>状態: {STATUS_LABEL[member.status]}</h3>
        {member.status === 'LEFT' ? (
          <div className="gray">退会した人は戻せません。再入会は新しいメンバーとして追加してください。</div>
        ) : (
          <>
            {member.status === 'ACTIVE' ? (
              <button type="button" className="btn" disabled={busy} onClick={() => onChange(member, 'PAUSED')}>
                休止にする
              </button>
            ) : (
              <button type="button" className="btn" disabled={busy} onClick={() => onChange(member, 'ACTIVE')}>
                在籍に戻す
              </button>
            )}{' '}
            <button type="button" className="btn danger" disabled={busy} onClick={() => onChange(member, 'LEFT')}>
              退会にする
            </button>
            <div className="note">退会は元に戻せません。過去の出欠と会費の記録は残ります。</div>
          </>
        )}
      </div>
      <div className="box">
        <h3>登録の間違いを消す</h3>
        <button type="button" className="btn quiet" disabled={busy} onClick={() => onDelete(member)}>
          この登録を消す
        </button>
        <div className="note">出欠や会費の記録がある人は消せません（退会にしてください）。</div>
      </div>
    </>
  );
}
