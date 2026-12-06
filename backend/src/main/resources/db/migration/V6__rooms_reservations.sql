-- 会場予約の表（要件定義書 2.7・4.1〜4.3、D-7・D-39〜D-42、#68）
-- rooms: 部屋は 4 つで固定（R-1）。編集の画面は作らないので、ここで入れる（客先資料の値。架空の施設）
CREATE TABLE rooms (
    id         bigint       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name       varchar(50)  NOT NULL UNIQUE,
    capacity   integer      NOT NULL CHECK (capacity > 0),
    fee_per_2h integer      NOT NULL CHECK (fee_per_2h >= 0)
);

INSERT INTO rooms (name, capacity, fee_per_2h) VALUES
    ('小会議室', 6, 300),
    ('第 1 会議室', 10, 500),
    ('第 2 会議室', 20, 800),
    ('多目的室', 30, 1200);

-- reservations: 自分たちの予約（OWN）と、他団体の予約（OTHER。段階 3 の次の PR で使う）を同じ表に持つ
-- 自分たち: 活動にひも付き、状態を持つ。他団体: 活動も状態も持たない
-- 予約は消さずに「不可」「キャンセル」にする（4.3）ので、活動は予約があると消せない（ON DELETE RESTRICT）
CREATE TABLE reservations (
    id          bigint       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    room_id     bigint       NOT NULL REFERENCES rooms (id),
    activity_id bigint       REFERENCES activities (id) ON DELETE RESTRICT,
    owner       varchar(10)  NOT NULL CHECK (owner IN ('OWN', 'OTHER')),
    reserved_on date         NOT NULL,
    start_time  time(0)      NOT NULL CHECK (extract(minute FROM start_time)::int % 15 = 0),
    end_time    time(0)      NOT NULL CHECK (extract(minute FROM end_time)::int % 15 = 0),
    status      varchar(10)  CHECK (status IN ('PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED')),
    fee         integer      NOT NULL DEFAULT 0 CHECK (fee >= 0),
    version     integer      NOT NULL DEFAULT 0,
    created_at  timestamptz  NOT NULL DEFAULT now(),
    CHECK (end_time > start_time),
    CHECK ((owner = 'OWN' AND activity_id IS NOT NULL AND status IS NOT NULL)
        OR (owner = 'OTHER' AND activity_id IS NULL AND status IS NULL))
);

-- 1 つの活動の有効な予約（申請中・確定）は 1 つまで（R-6・D-41）。不可・キャンセルは数えない
CREATE UNIQUE INDEX reservations_one_active_per_activity
    ON reservations (activity_id) WHERE status IN ('PENDING', 'CONFIRMED');

CREATE INDEX reservations_reserved_on ON reservations (reserved_on);
