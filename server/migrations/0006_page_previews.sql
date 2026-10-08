-- Thumbnail of each page (shared/preview.ts), refreshed whenever its document is stored.
alter table pages add column preview jsonb;
