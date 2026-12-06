-- 経費と初期残高の表（要件定義書 2.8・4.1・D-54〜D-57、#81）

-- 経費: 施設利用料も経費として持つ（D-8）。「経費に入れる」で作った時だけ reservation_id を持つ。
-- 同じ予約から 2 件目もありうる（キャンセル料など。D-57）ので、reservation_id は重なってよい。
-- 経費は本当に消せる（4.3）。予約は消さない（不可・キャンセルにする）ので、外部キーで足りる
CREATE TABLE expenses (
    id             bigint       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    reservation_id bigint       REFERENCES reservations (id),
    spent_on       date         NOT NULL,
    category       varchar(20)  NOT NULL CHECK (category IN
        ('FACILITY', 'MATERIAL', 'BOOK', 'SUPPLIES', 'COMMUNICATION', 'SALARY', 'OTHER')),
    amount         integer      NOT NULL CHECK (amount BETWEEN 1 AND 1000000),
    memo           varchar(100) NOT NULL DEFAULT '',
    version        integer      NOT NULL DEFAULT 0,
    created_at     timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX expenses_spent_on ON expenses (spent_on);
CREATE INDEX expenses_reservation ON expenses (reservation_id);

-- 初期残高: 1 行だけ（id = 1）。使い始めた月の 1 日の残高（D-11）。登録するまでは行が無い（0 円とみなさない）
CREATE TABLE opening_balance (
    id          smallint    PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    start_month date        NOT NULL CHECK (extract(day FROM start_month) = 1),
    amount      integer     NOT NULL CHECK (amount BETWEEN 0 AND 10000000),
    version     integer     NOT NULL DEFAULT 0
);
