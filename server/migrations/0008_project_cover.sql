-- The frame shown first on the project's card (a frame node id in one of its
-- pages; null = the first frame of the first page).
alter table projects add column cover_frame text check (char_length(cover_frame) <= 64);
