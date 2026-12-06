// 断られた応答を、画面が出し分けられる形にできるか（要件定義書 5.1）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NETWORK_MESSAGE, onDataChanged, request, toFailure } from './client';

describe('toFailure', () => {
  it('API の code を種類に変え、文と欄ごとの理由を残す', () => {
    const f = toFailure(400, { code: 'VALIDATION', message: '入力を確かめてください', fieldErrors: { name: '名前を入れてください' } });
    expect(f.kind).toBe('validation');
    expect(f.message).toBe('入力を確かめてください');
    expect(f.fieldErrors).toEqual({ name: '名前を入れてください' });
  });

  it('古い画面・見つからない・決まり', () => {
    expect(toFailure(409, { code: 'STALE', message: 'x' }).kind).toBe('stale');
    expect(toFailure(404, { code: 'NOT_FOUND', message: 'x' }).kind).toBe('notFound');
    expect(toFailure(409, { code: 'RULE', message: 'x' }).kind).toBe('rule');
    expect(toFailure(409, { code: 'DUPLICATE_EXPENSE', message: 'x' }).kind).toBe('duplicate');
    expect(toFailure(413, { code: 'TOO_LARGE', message: '送る内容が大きすぎます' }).message).toBe('送る内容が大きすぎます');
    expect(toFailure(413, { code: 'TOO_LARGE', message: 'x' }).kind).toBe('rule');
    expect(toFailure(411, { code: 'LENGTH_REQUIRED', message: 'x' }).kind).toBe('rule');
  });

  it('API の形でない 5xx は「つながらない」（API が止まっている）', () => {
    const f = toFailure(502, null);
    expect(f.kind).toBe('network');
    expect(f.message).toBe(NETWORK_MESSAGE);
  });
});

describe('request', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('通信が切れたら network の断りにする（保存できたように見せない）', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(request('GET', '/api/members')).rejects.toMatchObject({ kind: 'network' });
  });

  it('書き込みが成功した時と通信が切れた時に知らせる（読むだけ・断られた時は知らせない）', async () => {
    const listener = vi.fn();
    const stop = onDataChanged(listener);
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json(200, [])));
    await request('GET', '/api/members');
    expect(listener).not.toHaveBeenCalled();

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json(409, { code: 'RULE', message: 'x' })));
    await expect(request('POST', '/api/fees/payments', {})).rejects.toMatchObject({ kind: 'rule' });
    expect(listener).not.toHaveBeenCalled();

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json(201, { id: 1 })));
    await request('POST', '/api/members', {});
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(null, { status: 204 })));
    await request('DELETE', '/api/fees/payments/1?memberId=1');
    expect(listener).toHaveBeenCalledTimes(2);

    // 書き込みの通信が切れた時も知らせる（保存できたか分からないので、読み直してもらう）。読むだけなら知らせない
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(request('POST', '/api/members', {})).rejects.toMatchObject({ kind: 'network' });
    expect(listener).toHaveBeenCalledTimes(3);
    await expect(request('GET', '/api/members')).rejects.toMatchObject({ kind: 'network' });
    expect(listener).toHaveBeenCalledTimes(3);

    stop();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json(201, { id: 2 })));
    await request('POST', '/api/members', {});
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('204 は中身なしで成功', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    await expect(request('DELETE', '/api/members/1?version=0')).resolves.toBeUndefined();
  });
});
