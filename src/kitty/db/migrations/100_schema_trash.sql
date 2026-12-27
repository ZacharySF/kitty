-- A deleted map waits here as it was, for the 30 days a page stays in Trash. `map_id` is the number it had: it gets it
-- back unless another map took it meanwhile. `page_id` is the note page whose map it was.
CREATE TABLE schema_trash (
    id INTEGER PRIMARY KEY,
    map_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    mode TEXT NOT NULL,
    graph_json TEXT NOT NULL,
    viewport_json TEXT NOT NULL,
    previous_json TEXT,
    revision INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    page_id INTEGER,
    deleted_at TEXT NOT NULL
);
