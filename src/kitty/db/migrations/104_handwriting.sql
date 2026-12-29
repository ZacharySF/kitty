-- What was read of the handwriting on drawing pages (server/src/notes/hand.rs; kitty.core.rika.hand asks the model).
-- A page is named by its block, a stroke by its id on the page. Nothing here is a copy of what was written.
CREATE TABLE hand_lines (
    id      INTEGER PRIMARY KEY AUTOINCREMENT, -- never a number again: a window may still show the old line
    page_id TEXT NOT NULL,
    strokes TEXT NOT NULL,               -- the ids of its strokes, a JSON list
    ink     TEXT NOT NULL,               -- a hash of those strokes' ink: another ink has not been read
    text    TEXT NOT NULL,               -- as it is searched; '' where nothing is written there
    latex   TEXT,                        -- NULL for words
    unsure  TEXT NOT NULL DEFAULT '[]',  -- the signs two readers took for different ones: [{at, to, choices, strokes}]
    read_at TEXT NOT NULL,
    gone_at TEXT                         -- its ink was erased or changed; an Undo within a day brings the reading back
);
CREATE INDEX hand_lines_page ON hand_lines(page_id);

-- How far a page is read: up to this revision of it nothing is left to read.
CREATE TABLE hand_pages (
    page_id  TEXT PRIMARY KEY,
    revision INTEGER NOT NULL
);

-- The signs he settled: how each was written, between which two it was open, and which it is.
CREATE TABLE hand_signs (
    id      INTEGER PRIMARY KEY,
    shape   TEXT NOT NULL,               -- web/src/lib/ink/shape.ts
    choices TEXT NOT NULL,               -- the two, sorted, a JSON list
    chosen  TEXT NOT NULL
);

-- The lines drawn under a date: the calendar's entry each one made.
CREATE TABLE hand_dates (
    page_id TEXT NOT NULL,
    stroke  TEXT NOT NULL,
    kind    TEXT NOT NULL CHECK (kind IN ('event', 'task')),
    item    TEXT NOT NULL,
    PRIMARY KEY (page_id, stroke)
);
