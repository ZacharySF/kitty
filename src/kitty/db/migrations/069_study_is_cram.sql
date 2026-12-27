-- foreign_keys: off
-- Study is Cram (kitty.cram_runtime): the projects and tasks Study kept of its own have no page
-- left. Their rows stay in their tables; nothing finds, asks about or undoes them any more.
-- The header line above is for the last step, which makes study_subjects again.

DROP TRIGGER IF EXISTS search_study_projects_insert;
DROP TRIGGER IF EXISTS search_study_projects_update;
DROP TRIGGER IF EXISTS search_study_projects_delete;
DROP TRIGGER IF EXISTS search_study_tasks_insert;
DROP TRIGGER IF EXISTS search_study_tasks_update;
DROP TRIGGER IF EXISTS search_study_tasks_delete;
DELETE FROM search_pending WHERE kind IN ('study_project', 'study_task');
DELETE FROM search_docs WHERE kind IN ('study_project', 'study_task');

-- What Rika did to one cannot be undone; a change to a calendar task names its undo_id.
UPDATE rika_actions SET reversible = 0, undo_json = NULL
WHERE tool IN ('create_study_task', 'complete_task', 'reschedule_task', 'drop_task')
    AND json_extract(undo_json, '$.undo_id') IS NULL;

-- Her check-ins on one are over.
UPDATE rika_plans SET status = 'dismissed'
WHERE status = 'pending' AND id IN (SELECT plan_id FROM rika_followups WHERE subject_kind = 'study_task');
UPDATE rika_followups SET status = 'expired'
WHERE subject_kind = 'study_task' AND status IN ('scheduled', 'asked');

-- Every other question still waits for its answer, which runs with the tools she has now: one kind of
-- task, and what she offered for Study is an ordinary one. `told` finds the calls (and the slots that
-- name a tool) wherever they are in a plan's items; `turned` puts each into its new words, one after
-- the other. A null in json_patch takes the name away.
WITH RECURSIVE
    told(plan, step, path, tool, args) AS (
        SELECT rika_plans.id, row_number() OVER (PARTITION BY rika_plans.id ORDER BY part.id),
            part.fullkey, json_extract(part.value, '$.tool'), json_extract(part.value, '$.args')
        FROM rika_plans, json_tree(rika_plans.items_json) AS part
        WHERE rika_plans.status = 'pending' AND part.type = 'object'
            AND json_extract(part.value, '$.tool') IN ('create_study_task', 'complete_task', 'reschedule_task', 'drop_task')
    ),
    turned(plan, step, items) AS (
        SELECT id, 0, items_json FROM rika_plans WHERE id IN (SELECT plan FROM told)
        UNION ALL
        SELECT turned.plan, told.step, CASE WHEN told.args IS NULL
            THEN json_set(turned.items, told.path || '.tool', replace(told.tool, 'create_study_task', 'create_task'))
            ELSE json_set(turned.items, told.path || '.tool', replace(told.tool, 'create_study_task', 'create_task'),
                told.path || '.args', json_patch(told.args, json_object('kind', NULL, 'subject', NULL, 'due_date', NULL,
                    'due', coalesce(json_extract(told.args, '$.due_date'), json_extract(told.args, '$.due')))))
            END
        FROM turned JOIN told ON told.plan = turned.plan AND told.step = turned.step + 1
    )
UPDATE rika_plans
SET items_json = (SELECT items FROM turned WHERE turned.plan = rika_plans.id ORDER BY step DESC LIMIT 1)
WHERE id IN (SELECT plan FROM told);

-- Notes, sheets and Undo remember a class by its number, deleted or not, so no other class may get it:
-- the numbers go on from the highest that anything here still remembers. (A column cannot become
-- AUTOINCREMENT in place, and the table's triggers go with the old one.)
CREATE TABLE study_subjects_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, color TEXT NOT NULL DEFAULT '#7c6fdb',
    revision INTEGER NOT NULL DEFAULT 1
);
INSERT INTO study_subjects_new (id, name, color, revision) SELECT id, name, color, revision FROM study_subjects;
DROP TABLE study_subjects;
ALTER TABLE study_subjects_new RENAME TO study_subjects;
INSERT INTO sqlite_sequence (name, seq)
SELECT 'study_subjects', 0 WHERE NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'study_subjects');
UPDATE sqlite_sequence SET seq = max(seq,
    coalesce((SELECT max(json_extract(properties, '$.subject_id')) FROM blocks), 0),
    coalesce((SELECT max(CAST(entity_id AS INTEGER)) FROM record_events WHERE section = 'study' AND entity = 'subject'), 0))
WHERE name = 'study_subjects';

CREATE TRIGGER calendar_unlink_deleted_subject AFTER DELETE ON study_subjects BEGIN
    UPDATE calendar_events SET data = json_set(data, '$.subject_id', NULL)
        WHERE json_extract(data, '$.subject_id') = OLD.id;
    UPDATE calendar_exceptions SET data = json_set(data, '$.subject_id', NULL)
        WHERE json_extract(data, '$.subject_id') = OLD.id;
    UPDATE calendar_tasks SET data = json_set(data, '$.subject_id', NULL)
        WHERE json_extract(data, '$.subject_id') = OLD.id;
END;
CREATE TRIGGER search_study_subjects_insert AFTER INSERT ON study_subjects BEGIN
    INSERT OR IGNORE INTO search_pending(kind, ref) VALUES ('study_subject', new.id);
END;
CREATE TRIGGER search_study_subjects_update AFTER UPDATE OF name ON study_subjects BEGIN
    INSERT OR IGNORE INTO search_pending(kind, ref) VALUES ('study_subject', new.id);
END;
CREATE TRIGGER search_study_subjects_delete AFTER DELETE ON study_subjects BEGIN
    INSERT OR IGNORE INTO search_pending(kind, ref) VALUES ('study_subject', old.id);
END;
