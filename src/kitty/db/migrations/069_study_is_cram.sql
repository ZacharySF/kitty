-- Study is Cram (kitty.cram_runtime): the projects and tasks Study kept of its own have no page
-- left to open from a search, so the index lets go of them. Their rows stay in their tables.
DROP TRIGGER IF EXISTS search_study_projects_insert;
DROP TRIGGER IF EXISTS search_study_projects_update;
DROP TRIGGER IF EXISTS search_study_projects_delete;
DROP TRIGGER IF EXISTS search_study_tasks_insert;
DROP TRIGGER IF EXISTS search_study_tasks_update;
DROP TRIGGER IF EXISTS search_study_tasks_delete;
DELETE FROM search_pending WHERE kind IN ('study_project', 'study_task');
DELETE FROM search_docs WHERE kind IN ('study_project', 'study_task');
-- Rika's task tools know one kind of task now; a question she asked before still has its answers.
UPDATE rika_plans SET items_json = replace(items_json, ', "kind": "task"', '') WHERE status = 'pending';
