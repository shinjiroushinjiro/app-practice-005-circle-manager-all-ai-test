-- 月会費の設定と支払いの表（要件定義書 2.4・4.1・4.2、#38）

-- 設定: 1 行だけ（id = 1）。月会費の額は 1 か所だけで変え、変えた後の記録から効く（D-4）
CREATE TABLE settings (
    id          smallint    PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    monthly_fee integer     NOT NULL CHECK (monthly_fee BETWEEN 1 AND 1000000),
    version     integer     NOT NULL DEFAULT 0
);

INSERT INTO settings (id, monthly_fee) VALUES (1, 3000);

-- 会費の支払い: 対象の月は、その月の 1 日で持つ。同じ人・同じ月は 1 つだけ（F-2。同時に届いても DB が断る）
-- 金額は、受け取った時の月会費を保存する（後で設定を変えても、過去の記録と収支は変わらない。4.2）
-- メンバーは、支払いの記録があると消せない（4.3。外部キーで DB が断る）
CREATE TABLE fee_payments (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    member_id    bigint      NOT NULL REFERENCES members (id),
    target_month date        NOT NULL CHECK (extract(day FROM target_month) = 1),
    received_on  date        NOT NULL,
    amount       integer     NOT NULL CHECK (amount BETWEEN 1 AND 1000000),
    created_at   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (member_id, target_month)
);

CREATE INDEX fee_payments_target_month ON fee_payments (target_month);
