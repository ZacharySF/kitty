-- The Resumes module (docs/resume-module-design.md). The resumes themselves are files; these
-- rows say where they are, whether Rika may read them, and how they tie in with ApplyAI.
CREATE TABLE resume_module (
    id     INTEGER PRIMARY KEY CHECK (id = 1),
    folder TEXT NOT NULL DEFAULT '',        -- '' is resumes/sources in the workspace
    rika   INTEGER NOT NULL DEFAULT 0 CHECK (rika IN (0, 1))
);
-- The Resume Workshop's opt-in to showing Rika resume text carries over.
INSERT INTO resume_module (id, rika) SELECT 1, enabled FROM workshop_ai_settings WHERE id = 1;
INSERT OR IGNORE INTO resume_module (id) VALUES (1);

-- A registered PDF that was exported here, and the source file it was made from.
CREATE TABLE resume_exports (
    resume_id  INTEGER PRIMARY KEY REFERENCES resumes(id),
    version    TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX resume_exports_version ON resume_exports(version);

-- A resume copied for one job.
CREATE TABLE resume_copies (
    version    TEXT PRIMARY KEY,
    job_id     INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
);
CREATE INDEX resume_copies_job ON resume_copies(job_id);

-- What the person did with a suggested wording, by the reason it gave (Rika's career memory).
CREATE TABLE resume_answers (
    id         INTEGER PRIMARY KEY,
    why        TEXT NOT NULL CHECK (length(trim(why)) > 0),
    used       INTEGER NOT NULL CHECK (used IN (0, 1)),
    created_at TEXT NOT NULL
);
