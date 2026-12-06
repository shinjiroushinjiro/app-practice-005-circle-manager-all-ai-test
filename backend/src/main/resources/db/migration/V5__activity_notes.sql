-- 活動メモの表（要件定義書 2.6・4.1・4.3、#58）
-- 活動ごとに 1 つ（活動の id が主キー）。活動を消すと、メモも一緒に消える（4.3）
-- 4 つの欄は各 2,000 文字まで（2.10）。どれか 1 つは書く（D-32。空白だけは空とみなす）
-- version は、2 つの画面で同じメモを直した時に、後の方を断るため（4.2・D-35）
CREATE TABLE activity_notes (
    activity_id  bigint       PRIMARY KEY REFERENCES activities (id) ON DELETE CASCADE,
    content      text         NOT NULL DEFAULT '' CHECK (length(content) <= 2000),
    good_points  text         NOT NULL DEFAULT '' CHECK (length(good_points) <= 2000),
    improvements text         NOT NULL DEFAULT '' CHECK (length(improvements) <= 2000),
    handover     text         NOT NULL DEFAULT '' CHECK (length(handover) <= 2000),
    version      integer      NOT NULL DEFAULT 0,
    created_at   timestamptz  NOT NULL DEFAULT now(),
    CHECK (length(btrim(content || good_points || improvements || handover)) > 0)
);
