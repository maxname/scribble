-- A component's master (shared/component-master.ts): the first block of its
-- document `component:<id>` as plain node JSON, refreshed whenever the
-- document is stored. SQL null: not computed yet (backfilled at startup);
-- JSON null: computed, the document holds no block.
alter table components add column master jsonb;
