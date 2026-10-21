-- The referable blocks of each page (shared/page-blocks.ts `StoredPageBlocks`):
-- what participants on other pages link to, refreshed whenever the page's
-- document is stored, like its thumbnail.
alter table pages add column blocks jsonb;
