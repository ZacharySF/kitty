-- Flashcards left the Workspace module for one of its own. A workspace already in use keeps it on:
-- the first start after this adds it to the build file's modules, once (kitty.core.builds.project).
-- A build is projected on a workspace's first open, so a database without one is new.
ALTER TABLE build_state ADD COLUMN keep_flashcards INTEGER NOT NULL DEFAULT 0 CHECK (keep_flashcards IN (0, 1));
UPDATE build_state SET keep_flashcards = 1 WHERE applied_hash IS NOT NULL;
