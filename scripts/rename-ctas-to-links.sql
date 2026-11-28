-- One-off (2026-11-28): rename the resources repeater `ctas` (label + url) to
-- `links` (link + label), the name the code and seed use. Run right after the
-- deploy that ships the matching code, with the site stopped and a backup taken:
--
--   sudo systemctl stop ruthsmarriage
--   sudo -u ruthsmarriage sqlite3 /home/ruthsmarriage/data/emdash.db ".backup '/home/ruthsmarriage/emdash-before-links.db'"
--   sudo -u ruthsmarriage sqlite3 /home/ruthsmarriage/data/emdash.db < /home/ruthsmarriage/app/scripts/rename-ctas-to-links.sql
--   sudo systemctl start ruthsmarriage
--
-- Safe to run twice: every step only touches rows that still say `ctas`.

BEGIN;

-- 1. The field definition (what the admin edit page shows).
UPDATE _emdash_fields
SET slug = 'links',
    label = 'Links',
    validation = '{"subFields":[{"slug":"link","label":"Link","type":"url"},{"slug":"label","label":"Label","type":"string"}]}'
WHERE slug = 'ctas'
  AND collection_id = (SELECT id FROM _emdash_collections WHERE slug = 'resources');

-- 2. The column on the resources table, and each row's `url` key → `link`.
-- (Fails harmlessly with "no such column" on a second run; nothing after it
-- depends on the column still being called ctas.)
ALTER TABLE ec_resources RENAME COLUMN ctas TO links;

UPDATE ec_resources
SET links = (
    SELECT json_group_array(json_object('link', json_extract(value, '$.url'), 'label', json_extract(value, '$.label')))
    FROM json_each(ec_resources.links)
)
WHERE json_valid(links) AND json_array_length(links) > 0
  AND json_extract(links, '$[0].url') IS NOT NULL;

-- 3. Saved revisions, so restoring an old one brings the links back too.
UPDATE revisions
SET data = json_set(
    json_remove(data, '$.ctas'),
    '$.links',
    json((
        SELECT json_group_array(json_object('link', json_extract(value, '$.url'), 'label', json_extract(value, '$.label')))
        FROM json_each(json_extract(revisions.data, '$.ctas'))
    ))
)
WHERE collection = 'resources' AND json_type(data, '$.ctas') = 'array';

COMMIT;
