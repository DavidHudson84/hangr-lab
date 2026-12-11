-- lab_0005 (11 Dec 2026): the Lab's own common answers under the test and fabric forms, { list: [text] }.
-- Hangr's default lists live in app.js; this holds only what a Lab admin adds.
-- Read and written under lab_settings' existing policies (staff and clients read, admins write).
alter table public.lab_settings add column if not exists quick_picks jsonb not null default '{}'::jsonb;
alter table public.lab_settings drop constraint if exists lab_settings_quick_picks_object;
alter table public.lab_settings add constraint lab_settings_quick_picks_object check (jsonb_typeof(quick_picks) = 'object');
