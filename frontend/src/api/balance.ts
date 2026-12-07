// 経費・初期残高・収支の API（backend の BalanceController・SummaryController と同じ形）。#85
import { request } from './client';

export type ExpenseCategory = 'FACILITY' | 'MATERIAL' | 'BOOK' | 'SUPPLIES' | 'COMMUNICATION' | 'SALARY' | 'OTHER';

/** 区分の並びと、画面に出す名前（要件定義書 E-1・D-54） */
export const CATEGORIES: { value: ExpenseCategory; label: string }[] = [
  { value: 'FACILITY', label: '施設利用料' },
  { value: 'MATERIAL', label: '教材' },
  { value: 'BOOK', label: '書籍代' },
  { value: 'SUPPLIES', label: '消耗品' },
  { value: 'COMMUNICATION', label: '通信費' },
  { value: 'SALARY', label: '管理者の給与' },
  { value: 'OTHER', label: 'その他' },
];

export const categoryLabel = (c: ExpenseCategory): string => CATEGORIES.find((x) => x.value === c)?.label ?? c;

export type Expense = {
  id: number;
  reservationId: number | null;
  spentOn: string;
  category: ExpenseCategory;
  amount: number;
  memo: string;
  version: number;
};

/** 登録するまでは registered = false で、ほかは null（0 円とはしない。D-56） */
export type OpeningBalance = {
  registered: boolean;
  startMonth: string | null; // 2026-04 の形
  amount: number | null;
  version: number | null;
};

/** carryIn・carryOut は、残高が未登録の時と、残高の月より前の月は null */
export type MonthBalance = {
  month: string;
  openingRegistered: boolean;
  carryIn: number | null;
  income: number;
  expense: number;
  net: number;
  carryOut: number | null;
  expenseByCategory: { category: ExpenseCategory; amount: number }[];
  /** その月に出席したのにまだ受け取っていない会費（参考。収入・差額・繰越には入らない。D-61） */
  unpaidCount: number;
  unpaidAmount: number;
};

export type YearBalance = {
  year: number;
  openingRegistered: boolean;
  months: MonthBalance[];
  income: number;
  expense: number;
  net: number;
  carryIn: number | null;
  carryOut: number | null;
  /** 12 か月の未払いの合計（延べの人数と金額。参考。D-61） */
  unpaidCount: number;
  unpaidAmount: number;
};

export type ExpenseInput = { spentOn: string; category: ExpenseCategory; amount: number; memo: string };

export const getExpenses = (month: string) =>
  request<Expense[]>('GET', `/api/expenses?month=${encodeURIComponent(month)}`);

/** 経費の登録。reservationId は会場の「経費に入れる」（E-2）の時だけ。confirmDuplicate は「それでも入れる」と確かめた印（D-57） */
export const createExpense = (input: ExpenseInput, reservationId?: number, confirmDuplicate?: boolean) =>
  request<Expense>('POST', '/api/expenses', { ...input, reservationId, confirmDuplicate });

export const updateExpense = (id: number, input: ExpenseInput, version: number) =>
  request<Expense>('PUT', `/api/expenses/${id}`, { ...input, version });

export const deleteExpense = (id: number) => request<void>('DELETE', `/api/expenses/${id}`);

export const getOpening = () => request<OpeningBalance>('GET', '/api/opening-balance');

export const registerOpening = (startMonth: string, amount: number) =>
  request<OpeningBalance>('POST', '/api/opening-balance', { startMonth, amount });

export const changeOpening = (startMonth: string, amount: number, version: number) =>
  request<OpeningBalance>('PUT', '/api/opening-balance', { startMonth, amount, version });

export const getMonthBalance = (month: string) =>
  request<MonthBalance>('GET', `/api/balance/month?month=${encodeURIComponent(month)}`);

export const getYearBalance = (year: number) => request<YearBalance>('GET', `/api/balance/year?year=${year}`);
