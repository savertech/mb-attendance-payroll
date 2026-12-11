-- Where each store's card sits on the dashboard (Settings → Store & Shifts → Row and Position).
-- Empty means "after the numbered stores", sorted by name. The app also adds these columns by itself.
alter table stores add column if not exists board_row int check (board_row between 1 and 99);
alter table stores add column if not exists board_position int check (board_position between 1 and 99);
