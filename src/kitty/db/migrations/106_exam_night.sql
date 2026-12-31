-- What his drawing pages do for him the night before an exam (server/src/notes/exam.rs, web/src/lib/exam). A page is named by
-- its block, as in 104.

-- What he erased and wrote again in the same place right after: the strokes that are gone. They are on no page, so nothing
-- exports, searches or reads them.
CREATE TABLE hand_rewritten (
    id      INTEGER PRIMARY KEY,
    page_id TEXT NOT NULL,
    at      INTEGER NOT NULL,            -- when they were erased, in ms since 1970
    strokes TEXT NOT NULL                -- as a page has them, a JSON list
);
CREATE INDEX hand_rewritten_page ON hand_rewritten(page_id);

-- The problems found on a part of a page that came out right when they were worked out again (kitty.core.rika.hand_solve).
CREATE TABLE hand_problems (
    page_id  TEXT NOT NULL,
    spot     TEXT NOT NULL,              -- a hash of the part's ink: other ink is another part
    problems TEXT NOT NULL,              -- a JSON list, '[]' where there is none
    asked_at TEXT NOT NULL,
    PRIMARY KEY (page_id, spot)
);
