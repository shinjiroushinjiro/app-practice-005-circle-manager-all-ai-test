-- 準備タスクの表（要件定義書 2.5・4.1・4.3、#54）
-- 活動を消すと、その準備タスクも一緒に消える（4.3）。ほかの記録には影響しない
-- version は、2 つの画面で同じタスクを直した時に、後の方を断るため（4.2・D-30）
CREATE TABLE prep_tasks (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    activity_id bigint      NOT NULL REFERENCES activities (id) ON DELETE CASCADE,
    content     varchar(100) NOT NULL CHECK (length(btrim(content)) > 0),
    done        boolean     NOT NULL DEFAULT false,
    version     integer     NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX prep_tasks_activity ON prep_tasks (activity_id);
