-- What Rika said about a spot of a drawing page (kitty.core.rika.hand_ask), so that asking again shows it at once.
CREATE TABLE hand_answers (
    page_id  TEXT NOT NULL,
    spot     TEXT NOT NULL,              -- a hash of its ink (web/src/lib/ink/spot.ts): other ink is another spot
    result   TEXT NOT NULL,              -- LaTeX; '' where there is none
    says     TEXT NOT NULL,
    asked_at TEXT NOT NULL,
    PRIMARY KEY (page_id, spot)
);
