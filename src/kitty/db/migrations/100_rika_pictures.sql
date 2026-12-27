-- Pictures sent to Rika (kitty.core.rika.pictures): the files a message carries, as
-- ``[{name, width, height}]`` in data/rika-pictures.
ALTER TABLE rika_messages ADD COLUMN images_json TEXT NOT NULL DEFAULT '[]';

-- The OpenRouter models (ai_models) that read pictures, with OpenRouter's price per picture, from the
-- same /models refresh. Until the next refresh, the families all of whose models do.
CREATE TABLE ai_model_pictures (
    id    TEXT PRIMARY KEY,
    price TEXT NOT NULL
);
INSERT INTO ai_model_pictures(id, price)
SELECT id, '0' FROM ai_models
WHERE id LIKE 'anthropic/claude-%' OR id LIKE 'google/gemini-%' OR id LIKE 'openai/gpt-4o%' OR id LIKE 'openai/gpt-5%';
