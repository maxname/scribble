-- The diagrams of each page (shared/page-diagrams.ts `StoredPageDiagrams`):
-- the project's templates the «+ Вставить» palette offers as copies,
-- refreshed whenever the page's document is stored, like its block index.
alter table pages add column diagrams jsonb;
