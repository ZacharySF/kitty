-- A note page's or quick note's class: the root block's ``subject_id`` property, a
-- study_subjects ID (kitty.core.notes.subject, kitty.core.quick_notes.subject). It stays
-- in the block properties so op_log replay keeps it; readers LEFT JOIN study_subjects, so
-- a deleted class reads as no class. This index serves Study → Notes' per-class lists.
CREATE INDEX blocks_root_subject ON blocks(type, json_extract(properties, '$.subject_id'))
WHERE parent_id IS NULL AND deleted_at IS NULL;
