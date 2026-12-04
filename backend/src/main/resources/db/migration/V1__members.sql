-- メンバーの表（要件定義書 2.2・4.1、#19）
-- 状態の値: ACTIVE（在籍）・PAUSED（休止）・LEFT（退会）。退会は戻せない（M-2。決まりは API で守る）
-- version: 2 つのタブで同じ人を直したとき、後から保存した方を断るための番号（4.2）
-- 入力の決まり（2.10）は API と画面で確かめ、DB でも最後の守りとして決まりを書く
CREATE TABLE members (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name       varchar(50)   NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 50),
    joined_on  date          NOT NULL,
    status     varchar(10)   NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAUSED', 'LEFT')),
    memo       varchar(2000) NOT NULL DEFAULT '',
    version    integer       NOT NULL DEFAULT 0,
    created_at timestamptz   NOT NULL DEFAULT now()
);
