-- 他団体の予約（R-3）に、団体名やメモの欄を足す。他団体の予約だけが持つ（自分たちの予約は活動の題名で分かる）
ALTER TABLE reservations ADD COLUMN label varchar(30);
ALTER TABLE reservations ADD CONSTRAINT reservations_label_only_other CHECK (owner = 'OTHER' OR label IS NULL);

-- 施設の利用不可日（R-4）。room_id が空なら、全部の部屋が使えない日
CREATE TABLE closed_days (
    id         bigint       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    room_id    bigint       REFERENCES rooms (id),
    closed_on  date         NOT NULL,
    reason     varchar(50),
    version    integer      NOT NULL DEFAULT 0,
    created_at timestamptz  NOT NULL DEFAULT now()
);

-- 同じ日・同じ範囲（全部の部屋、または同じ部屋）は 1 つだけ（D-44）。空の room_id は 0 として数える
CREATE UNIQUE INDEX closed_days_one_per_scope ON closed_days (COALESCE(room_id, 0), closed_on);

CREATE INDEX closed_days_closed_on ON closed_days (closed_on);
