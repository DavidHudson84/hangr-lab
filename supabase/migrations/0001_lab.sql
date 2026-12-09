-- Hangr Lab: dry clean fabric testing and care reports.
-- Lives in the Hangr Ops Supabase project (pswvmkrtnantiwjoexyq) so staff use one login.
-- Every table is lab_ prefixed; nothing here touches the Hangr Ops tables.

-- ---------- who's who ----------
create table public.lab_clients (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  name text not null,
  contact_name text, contact_email text, phone text,
  template text not null default 'standard',
  notes text, active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.lab_members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  org_id uuid not null references public.orgs(id) on delete cascade,
  role text not null check (role in ('admin','tester','client')),
  client_id uuid references public.lab_clients(id) on delete cascade,
  full_name text,
  created_at timestamptz not null default now(),
  check ((role = 'client') = (client_id is not null))
);
create unique index lab_members_one on public.lab_members (user_id, org_id, coalesce(client_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table public.lab_settings (
  org_id uuid primary key references public.orgs(id) on delete cascade,
  lab_name text not null,
  address text,
  prefix text not null default 'L',
  disclaimer text not null default 'Professional cleaning trial and care assessment of the swatch supplied. Results apply only to the sample tested and are not a NATA-accredited laboratory test. The care label remains the responsibility of the garment supplier.',
  default_laboratory text
);

create table public.lab_counters (org_id uuid, kind text, n int not null default 0, primary key (org_id, kind));

-- ---------- the work ----------
create table public.lab_batches (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  client_id uuid not null references public.lab_clients(id) on delete restrict,
  ref text,
  season text, title text,
  status text not null default 'submitted' check (status in ('submitted','received','testing','reported','closed')),
  due_date date,
  notes text,
  submitted_by uuid default auth.uid(), submitted_at timestamptz not null default now(),
  received_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.lab_samples (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  client_id uuid not null references public.lab_clients(id) on delete restrict,
  batch_id uuid not null references public.lab_batches(id) on delete cascade,
  report_no text,
  fabric_code text, description text, colour text, composition text, supplier text,
  intended_care text, watch_for text,
  processes text[] not null default '{F-normal}',
  status text not null default 'submitted' check (status in ('submitted','received','testing','review','approved')),
  received_at timestamptz, notes text, sort int,
  created_at timestamptz not null default now()
);
create index on public.lab_samples (batch_id);

create table public.lab_tests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  client_id uuid not null references public.lab_clients(id) on delete restrict,
  sample_id uuid not null references public.lab_samples(id) on delete cascade,
  version int not null default 1,
  supersedes uuid references public.lab_tests(id),
  change_reason text,
  method text not null default 'Professional Dry Clean',
  solvent text not null default 'F' check (solvent in ('P','F','W')),
  process text not null default 'normal' check (process in ('normal','mild')),
  cycles int not null default 1 check (cycles between 1 and 20),
  laboratory text, machine text, ballast text,
  tested_at date, tested_by uuid, tested_by_name text,
  warp_before numeric[], warp_after numeric[], weft_before numeric[], weft_after numeric[],
  shrink_warp numeric, shrink_weft numeric,
  colour_change numeric check (colour_change between 1 and 5), colour_change_note text,
  colour_staining numeric check (colour_staining between 1 and 5), colour_staining_note text,
  surface text check (surface in ('pass','fail','na')), surface_note text,
  handle text check (handle in ('pass','fail','na')), handle_note text,
  delamination text check (delamination in ('pass','fail','na')), delamination_note text,
  embellishment text check (embellishment in ('pass','fail','na')), embellishment_note text,
  visual_notes text,
  care_codes text[] not null default '{}', care_text text,
  measured jsonb, ai jsonb,
  status text not null default 'draft' check (status in ('draft','tested','reviewed','approved','superseded')),
  reviewed_by uuid, reviewed_by_name text, reviewed_at timestamptz,
  approved_by uuid, approved_by_name text, approved_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.lab_tests (sample_id);

create table public.lab_photos (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  client_id uuid not null references public.lab_clients(id) on delete restrict,
  sample_id uuid not null references public.lab_samples(id) on delete cascade,
  test_id uuid references public.lab_tests(id) on delete set null,
  kind text not null check (kind in ('intake','before','after','pair','staining','detail')),
  path text not null unique, caption text,
  created_by uuid default auth.uid(), created_at timestamptz not null default now()
);
create index on public.lab_photos (sample_id);

-- ---------- access helpers (evaluated once per query, never per row) ----------
create or replace function public.lab_staff_org_ids() returns uuid[] language sql stable security definer set search_path = public, app as $$
  select case when is_platform_admin() then (select coalesce(array_agg(id), '{}') from orgs)
              when app.mfa_ok() then (select coalesce(array_agg(distinct org_id), '{}') from lab_members where user_id = auth.uid() and role in ('admin','tester'))
              else '{}' end $$;
create or replace function public.lab_admin_org_ids() returns uuid[] language sql stable security definer set search_path = public, app as $$
  select case when is_platform_admin() then (select coalesce(array_agg(id), '{}') from orgs)
              when app.mfa_ok() then (select coalesce(array_agg(distinct org_id), '{}') from lab_members where user_id = auth.uid() and role = 'admin')
              else '{}' end $$;
create or replace function public.lab_client_ids() returns uuid[] language sql stable security definer set search_path = public, app as $$
  select case when app.mfa_ok() then (select coalesce(array_agg(distinct client_id), '{}') from lab_members where user_id = auth.uid() and role = 'client')
              else '{}' end $$;

-- who am I, for the app (names of the lab and clients a client login can't read directly)
create or replace function public.lab_me() returns jsonb language sql stable security definer set search_path = public, app as $$
  select jsonb_build_object(
    'platform', is_platform_admin(),
    'mfa', app.mfa_ok(),
    'members', coalesce((select jsonb_agg(jsonb_build_object('org_id', m.org_id, 'role', m.role, 'client_id', m.client_id,
        'full_name', m.full_name, 'org_name', o.name, 'client_name', c.name, 'lab_name', s.lab_name))
      from lab_members m join orgs o on o.id = m.org_id left join lab_clients c on c.id = m.client_id left join lab_settings s on s.org_id = m.org_id
      where m.user_id = auth.uid()), '[]'),
    'orgs', case when is_platform_admin() then (select jsonb_agg(jsonb_build_object('org_id', o.id, 'org_name', o.name, 'lab_name', s.lab_name))
      from orgs o left join lab_settings s on s.org_id = o.id) else '[]' end) $$;

-- ---------- numbering, shrinkage and the approval lock ----------
create or replace function app.lab_next(p_org uuid, p_kind text) returns int language plpgsql security definer set search_path = public as $$
declare v int;
begin
  insert into lab_counters (org_id, kind, n) values (p_org, p_kind, 1)
  on conflict (org_id, kind) do update set n = lab_counters.n + 1 returning n into v;
  return v;
end $$;

create or replace function app.lab_batch_ins() returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  if new.ref is null then new.ref := 'B' || to_char(now() at time zone 'Australia/Melbourne', 'YY') || '-' || lpad(app.lab_next(new.org_id, 'batch')::text, 3, '0'); end if;
  return new;
end $$;
create trigger lab_batch_ins before insert on public.lab_batches for each row execute function app.lab_batch_ins();

create or replace function app.lab_sample_ins() returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  select org_id, client_id into new.org_id, new.client_id from lab_batches where id = new.batch_id;
  if new.report_no is null then
    new.report_no := coalesce((select prefix from lab_settings where org_id = new.org_id), 'L')
      || to_char(now() at time zone 'Australia/Melbourne', 'YY') || '-' || lpad(app.lab_next(new.org_id, 'sample')::text, 4, '0');
  end if;
  return new;
end $$;
create trigger lab_sample_ins before insert on public.lab_samples for each row execute function app.lab_sample_ins();

create or replace function app.lab_pct(b numeric[], a numeric[]) returns numeric language sql immutable as $$
  select round(avg((a[i] - b[i]) / b[i] * 100), 1)
  from generate_subscripts(b, 1) i where i <= coalesce(array_length(a, 1), 0) and b[i] > 0 and a[i] is not null $$;

create or replace function app.lab_test_write() returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  if tg_op = 'INSERT' then
    select org_id, client_id into new.org_id, new.client_id from lab_samples where id = new.sample_id;
    if new.laboratory is null then new.laboratory := (select default_laboratory from lab_settings where org_id = new.org_id); end if;
  else
    if old.status in ('approved','superseded') then
      -- an approved report never changes; the only move allowed is approved -> superseded by a new version
      if not (old.status = 'approved' and new.status = 'superseded'
              and (to_jsonb(new) - 'status' - 'updated_at') = (to_jsonb(old) - 'status' - 'updated_at')) then
        raise exception 'This report is approved and locked. Start a new version to change it.';
      end if;
    end if;
    new.org_id := old.org_id; new.client_id := old.client_id; new.sample_id := old.sample_id;
  end if;
  new.shrink_warp := app.lab_pct(new.warp_before, new.warp_after);
  new.shrink_weft := app.lab_pct(new.weft_before, new.weft_after);
  new.updated_at := now();
  return new;
end $$;
create trigger lab_test_write before insert or update on public.lab_tests for each row execute function app.lab_test_write();

create or replace function app.lab_photo_ins() returns trigger language plpgsql security definer set search_path = public as $$
begin
  select org_id, client_id into new.org_id, new.client_id from lab_samples where id = new.sample_id;
  return new;
end $$;
create trigger lab_photo_ins before insert on public.lab_photos for each row execute function app.lab_photo_ins();

-- ---------- status moves (who and when stamped by the database) ----------
create or replace function public.lab_set_status(p_test uuid, p_status text) returns void language plpgsql security definer set search_path = public, app as $$
declare t lab_tests; nm text; me uuid := auth.uid();
begin
  select * into t from lab_tests where id = p_test;
  if t.id is null or not (t.org_id = any(lab_staff_org_ids())) then raise exception 'Not allowed.'; end if;
  nm := coalesce((select full_name from lab_members where user_id = me and org_id = t.org_id and role <> 'client' limit 1),
                 (select email from auth.users where id = me));
  if p_status = 'tested' then
    if t.colour_change is null or t.shrink_warp is null or t.shrink_weft is null then
      raise exception 'Fill in colour change and both shrinkage measurements first.'; end if;
    update lab_tests set status = 'tested', tested_by = coalesce(tested_by, me), tested_by_name = coalesce(tested_by_name, nm),
      tested_at = coalesce(tested_at, (now() at time zone 'Australia/Melbourne')::date) where id = p_test;
    update lab_samples set status = 'review' where id = t.sample_id and status <> 'approved';
  elsif p_status = 'reviewed' then
    if t.status <> 'tested' then raise exception 'Mark it tested first.'; end if;
    if t.care_text is null or t.care_text = '' then raise exception 'Add the care recommendation before review.'; end if;
    update lab_tests set status = 'reviewed', reviewed_by = me, reviewed_by_name = nm, reviewed_at = now() where id = p_test;
  elsif p_status = 'approved' then
    if not (t.org_id = any(lab_admin_org_ids())) then raise exception 'Only a lab admin can approve.'; end if;
    if t.status <> 'reviewed' then raise exception 'It needs reviewing before approval.'; end if;
    update lab_tests set status = 'superseded' where id = t.supersedes and status = 'approved';
    update lab_tests set status = 'approved', approved_by = me, approved_by_name = nm, approved_at = now() where id = p_test;
    update lab_samples set status = 'approved' where id = t.sample_id;
  elsif p_status = 'draft' then
    if t.status in ('approved','superseded') then raise exception 'Approved reports are locked. Start a new version.'; end if;
    update lab_tests set status = 'draft', reviewed_by = null, reviewed_by_name = null, reviewed_at = null where id = p_test;
  else raise exception 'Unknown status %', p_status; end if;
end $$;

-- a new version of an approved report: copies everything, back to draft, with a reason
create or replace function public.lab_new_version(p_test uuid, p_reason text) returns uuid language plpgsql security definer set search_path = public, app as $$
declare t lab_tests; nid uuid;
begin
  select * into t from lab_tests where id = p_test;
  if t.id is null or not (t.org_id = any(lab_staff_org_ids())) then raise exception 'Not allowed.'; end if;
  if t.status <> 'approved' then raise exception 'Only an approved report needs a new version; edit this one.'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Say why it is changing.'; end if;
  insert into lab_tests (sample_id, version, supersedes, change_reason, method, solvent, process, cycles, laboratory, machine, ballast, tested_at,
    tested_by, tested_by_name, warp_before, warp_after, weft_before, weft_after, colour_change, colour_change_note, colour_staining, colour_staining_note,
    surface, surface_note, handle, handle_note, delamination, delamination_note, embellishment, embellishment_note, visual_notes, care_codes, care_text, measured, ai)
  select sample_id, (select max(version) + 1 from lab_tests where sample_id = t.sample_id), id, p_reason, method, solvent, process, cycles, laboratory, machine, ballast, tested_at,
    tested_by, tested_by_name, warp_before, warp_after, weft_before, weft_after, colour_change, colour_change_note, colour_staining, colour_staining_note,
    surface, surface_note, handle, handle_note, delamination, delamination_note, embellishment, embellishment_note, visual_notes, care_codes, care_text, measured, ai
  from lab_tests where id = p_test returning id into nid;
  update lab_samples set status = 'testing' where id = t.sample_id;
  return nid;
end $$;

-- ---------- row level security ----------
alter table public.lab_clients enable row level security;
alter table public.lab_members enable row level security;
alter table public.lab_settings enable row level security;
alter table public.lab_counters enable row level security;
alter table public.lab_batches enable row level security;
alter table public.lab_samples enable row level security;
alter table public.lab_tests enable row level security;
alter table public.lab_photos enable row level security;

create policy staff_all on public.lab_clients for all using (org_id = any((select lab_staff_org_ids())::uuid[])) with check (org_id = any((select lab_admin_org_ids())::uuid[]));
create policy client_read on public.lab_clients for select using (id = any((select lab_client_ids())::uuid[]));

create policy admin_all on public.lab_members for all using (org_id = any((select lab_admin_org_ids())::uuid[])) with check (org_id = any((select lab_admin_org_ids())::uuid[]));
create policy self_read on public.lab_members for select using (user_id = auth.uid());

create policy staff_read on public.lab_settings for select using (org_id = any((select lab_staff_org_ids())::uuid[]));
create policy admin_write on public.lab_settings for all using (org_id = any((select lab_admin_org_ids())::uuid[])) with check (org_id = any((select lab_admin_org_ids())::uuid[]));

create policy staff_all on public.lab_batches for all using (org_id = any((select lab_staff_org_ids())::uuid[])) with check (org_id = any((select lab_staff_org_ids())::uuid[]));
create policy client_read on public.lab_batches for select using (client_id = any((select lab_client_ids())::uuid[]));
create policy client_add on public.lab_batches for insert with check (client_id = any((select lab_client_ids())::uuid[]) and status = 'submitted');
create policy client_edit on public.lab_batches for update using (client_id = any((select lab_client_ids())::uuid[]) and status = 'submitted')
  with check (client_id = any((select lab_client_ids())::uuid[]) and status = 'submitted');

create policy staff_all on public.lab_samples for all using (org_id = any((select lab_staff_org_ids())::uuid[])) with check (true);
create policy client_read on public.lab_samples for select using (client_id = any((select lab_client_ids())::uuid[]));
create policy client_add on public.lab_samples for insert with check (status = 'submitted' and exists (select 1 from lab_batches b where b.id = batch_id and b.status = 'submitted' and b.client_id = any((select lab_client_ids())::uuid[])));
create policy client_edit on public.lab_samples for update using (status = 'submitted' and client_id = any((select lab_client_ids())::uuid[])) with check (status = 'submitted');
create policy client_del on public.lab_samples for delete using (status = 'submitted' and client_id = any((select lab_client_ids())::uuid[]));

create policy staff_all on public.lab_tests for all using (org_id = any((select lab_staff_org_ids())::uuid[])) with check (true);
create policy client_read on public.lab_tests for select using (status = 'approved' and client_id = any((select lab_client_ids())::uuid[]));

create policy staff_all on public.lab_photos for all using (org_id = any((select lab_staff_org_ids())::uuid[])) with check (true);
create policy client_read on public.lab_photos for select using (client_id = any((select lab_client_ids())::uuid[])
  and (test_id is null or exists (select 1 from lab_tests t where t.id = test_id and t.status = 'approved')));

-- the insert triggers set org_id from the parent row, so "with check (true)" above still can't write into another business:
-- the parent row must already be visible to the caller
create or replace function app.lab_guard_parent() returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  if is_platform_admin() then return new; end if;
  if not (new.org_id = any(lab_staff_org_ids())) and not (tg_table_name = 'lab_samples' and new.client_id = any(lab_client_ids())) then
    raise exception 'Not allowed.';
  end if;
  return new;
end $$;
create trigger lab_samples_guard after insert or update on public.lab_samples for each row execute function app.lab_guard_parent();
create trigger lab_tests_guard after insert or update on public.lab_tests for each row execute function app.lab_guard_parent();
create trigger lab_photos_guard after insert or update on public.lab_photos for each row execute function app.lab_guard_parent();

revoke all on public.lab_counters from anon, authenticated;
revoke execute on function public.lab_set_status(uuid, text), public.lab_new_version(uuid, text), public.lab_me() from anon;

-- ---------- photos: private bucket, path = <org>/<sample>/<file> ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lab', 'lab', false, 15728640, array['image/jpeg','image/png','image/webp','image/heic'])
on conflict (id) do nothing;

create policy lab_staff_rw on storage.objects for all to authenticated
  using (bucket_id = 'lab' and (storage.foldername(name))[1] = any((select public.lab_staff_org_ids())::text[]))
  with check (bucket_id = 'lab' and (storage.foldername(name))[1] = any((select public.lab_staff_org_ids())::text[]));
create policy lab_client_read on storage.objects for select to authenticated
  using (bucket_id = 'lab' and exists (select 1 from public.lab_photos p where p.path = name
         and p.client_id = any((select public.lab_client_ids())::uuid[])
         and (p.test_id is null or exists (select 1 from public.lab_tests t where t.id = p.test_id and t.status = 'approved'))));

-- Business-specific seed rows (first lab, clients, staff) are applied separately and kept out of this public repo.
