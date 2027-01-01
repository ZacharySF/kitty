-- What a reply promises in his name, as the model that wrote it named it: a JSON list of exact pieces of the
-- body. NULL: no model wrote it (a template, his own words, a draft from before this).
ALTER TABLE rika_mail_drafts ADD COLUMN promises_json TEXT;
