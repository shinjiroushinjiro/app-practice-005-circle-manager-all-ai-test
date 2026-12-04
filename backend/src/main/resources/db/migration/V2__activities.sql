-- 活動と出欠の表（要件定義書 2.3・4.1・4.2、#30）
-- 種類の値: PROGRAMMING（プログラミング勉強会）・READING（読書会）・ENGLISH（英会話）・OTHER（その他）
-- 入力の決まり（2.10）は API と画面で確かめ、DB でも最後の守りとして書く
CREATE TABLE activities (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    held_on    date          NOT NULL,
    start_time time(0)       NOT NULL CHECK (extract(minute FROM start_time)::int % 15 = 0),
    end_time   time(0)       NOT NULL CHECK (extract(minute FROM end_time)::int % 15 = 0),
    category   varchar(20)   NOT NULL CHECK (category IN ('PROGRAMMING', 'READING', 'ENGLISH', 'OTHER')),
    title      varchar(100)  NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 100),
    content    varchar(2000) NOT NULL DEFAULT '',
    cancelled  boolean       NOT NULL DEFAULT false,
    version    integer       NOT NULL DEFAULT 0,
    created_at timestamptz   NOT NULL DEFAULT now(),
    CHECK (end_time > start_time)
);

CREATE INDEX activities_held_on ON activities (held_on);

-- 出欠: 活動を作った時に、対象者の行を作る（A-2）。「欠席」にしなかった人は出席とみなす（D-3）
-- 活動を消すと、その出欠も一緒に消える（4.3）。メンバーは、出欠の行があると消せない（4.3・D-18 は API で扱う）
CREATE TABLE attendances (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    activity_id bigint  NOT NULL REFERENCES activities (id) ON DELETE CASCADE,
    member_id   bigint  NOT NULL REFERENCES members (id),
    absent      boolean NOT NULL DEFAULT false,
    UNIQUE (activity_id, member_id)
);

CREATE INDEX attendances_member_id ON attendances (member_id);
