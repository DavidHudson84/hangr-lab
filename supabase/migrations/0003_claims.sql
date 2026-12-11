-- lab_0003 Claim tests for Hangr Consultant clients (single login step 6, second joining idea; 11 Dec 2026).
-- David's decisions: any Consultant client can send a disputed garment from a claim ("Send to Hangr Lab" on the
-- claim); flat $95 ex GST a garment plus return postage; invoiced later by a new Hangr entity, so for now each
-- approved claim test adds a line to lab_charges (owed); the report gives findings plus a likely cause with reasons
-- (manufacturer / cleaning / customer / can't tell) under the not-NATA disclaimer; on approval the report shows on
-- the claim, the claim's fault field is pre-filled from the likely cause (editable) and letters can quote it.
-- Consultant businesses are linked by lab_clients.consultant_business. Consultant logins never get lab_members rows:
-- they reach their own claim jobs only through the consultant.lab_claim_* functions below.

alter table public.lab_clients add column if not exists consultant_business uuid unique references consultant.businesses(id) on delete set null;
alter table public.lab_batches add column if not exists kind text not null default 'season' check (kind in ('season','claim'));
alter table public.lab_batches add column if not exists claim_id text;          -- the claim line's id in the Consultant register
alter table public.lab_batches add column if not exists claim_detail jsonb;     -- what's disputed, garment, care label, return address
alter table public.lab_batches add column if not exists consultant_business uuid references consultant.businesses(id) on delete set null;
create unique index if not exists lab_batches_one_open_claim on public.lab_batches (consultant_business, claim_id)
  where kind = 'claim' and status <> 'closed';

alter table public.lab_tests add column if not exists likely_cause text check (likely_cause in ('manufacturer','cleaning','customer','unclear'));
alter table public.lab_tests add column if not exists cause_reason text;

alter table public.lab_settings add column if not exists claim_fee_ex_gst numeric not null default 95;
alter table public.lab_settings add column if not exists claim_address text;    -- where cleaners post garments

create table if not exists public.lab_charges (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  client_id uuid not null references public.lab_clients(id) on delete restrict,
  batch_id uuid references public.lab_batches(id) on delete set null,
  sample_id uuid unique references public.lab_samples(id) on delete set null,
  description text not null,
  amount_ex_gst numeric not null,
  status text not null default 'owed' check (status in ('owed','invoiced','waived')),
  invoice_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.lab_charges enable row level security;
revoke all on public.lab_charges from anon;
drop policy if exists admin_all on public.lab_charges;
create policy admin_all on public.lab_charges for all
  using (org_id = any((select lab_admin_org_ids())::uuid[])) with check (org_id = any((select lab_admin_org_ids())::uuid[]));
drop policy if exists client_read on public.lab_charges;
create policy client_read on public.lab_charges for select
  using (client_id = any((select lab_client_ids())::uuid[]));
grant select, insert, update, delete on public.lab_charges to authenticated;

-- A claim test approved for the first time owes the flat fee (once per garment; a new version doesn't charge again).
create or replace function app.lab_claim_charge() returns trigger language plpgsql security definer set search_path = public, app as $$
declare b record; fee numeric;
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    select bt.*, s.report_no into b from lab_samples s join lab_batches bt on bt.id = s.batch_id where s.id = new.sample_id;
    if b.kind = 'claim' then
      if new.likely_cause is null or coalesce(trim(new.cause_reason), '') = '' then
        raise exception 'Fill in the likely cause and the reasons before approving a claim report.';
      end if;
      select claim_fee_ex_gst into fee from lab_settings where org_id = new.org_id;
      insert into lab_charges (org_id, client_id, batch_id, sample_id, description, amount_ex_gst)
      values (new.org_id, new.client_id, b.id, new.sample_id,
              'Claim garment test, report ' || coalesce(b.report_no, '') || ' (' || b.ref || ')', coalesce(fee, 95))
      on conflict (sample_id) do nothing;
      update lab_batches set status = 'reported' where id = b.id and status <> 'closed';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists lab_claim_charge on public.lab_tests;
create trigger lab_claim_charge after update of status on public.lab_tests for each row execute function app.lab_claim_charge();

-- ---------- Consultant side (owners, admins and managers of the business; staff never see claims) ----------
create or replace function consultant.lab_caller() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare a jsonb := consultant.my_access();
begin
  if a->>'business_id' is null then raise exception 'This login is not attached to a business.'; end if;
  if a->>'role' not in ('owner','admin','manager') then raise exception 'Only owners, admins and managers can use claims.'; end if;
  if (a->>'mfa_needed')::boolean then raise exception 'Enter the code from your authenticator app to carry on.'; end if;
  return (a->>'business_id')::uuid;
end $$;

-- Send one garment from a claim to Hangr Lab. p_detail: garment, fault, care_label, composition, colour,
-- what_happened, customer_first_name (no contact details), return_address, notes.
create or replace function consultant.lab_claim_send(p_claim_id text, p_detail jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare biz uuid := consultant.lab_caller(); lab uuid; cl uuid; bt lab_batches; sm lab_samples; bname text;
begin
  if coalesce(trim(p_claim_id), '') = '' then raise exception 'Which claim is this for?'; end if;
  if coalesce(trim(p_detail->>'garment'), '') = '' then raise exception 'Say what the garment is.'; end if;
  select org_id into lab from lab_settings order by org_id limit 1;
  if lab is null then raise exception 'Hangr Lab is not set up.'; end if;
  select name into bname from consultant.businesses where id = biz;
  select id into cl from lab_clients where consultant_business = biz;
  if cl is null then
    insert into lab_clients (org_id, name, template, consultant_business, notes)
    values (lab, bname, 'claim', biz, 'Hangr Consultant client (claim tests)') returning id into cl;
  end if;
  if exists (select 1 from lab_batches where consultant_business = biz and claim_id = p_claim_id and kind = 'claim' and status <> 'closed') then
    raise exception 'This claim already has a garment with Hangr Lab.';
  end if;
  insert into lab_batches (org_id, client_id, kind, title, claim_id, claim_detail, consultant_business, notes)
  values (lab, cl, 'claim', 'Claim: ' || left(p_detail->>'garment', 80), p_claim_id, p_detail, biz, p_detail->>'notes')
  returning * into bt;
  insert into lab_samples (org_id, client_id, batch_id, description, colour, composition, intended_care, watch_for, notes)
  values (lab, cl, bt.id, p_detail->>'garment', p_detail->>'colour', p_detail->>'composition', p_detail->>'care_label',
          p_detail->>'fault', p_detail->>'what_happened')
  returning * into sm;
  return jsonb_build_object('batch_id', bt.id, 'ref', bt.ref, 'report_no', sm.report_no, 'business', bname,
    'fee_ex_gst', (select claim_fee_ex_gst from lab_settings where org_id = lab),
    'post_to', (select coalesce(claim_address, lab_name) from lab_settings where org_id = lab));
end $$;

-- Status and, once approved, the findings for this business's claims.
create or replace function consultant.lab_claim_status(p_claim_ids text[] default null) returns jsonb
language sql stable security definer set search_path = public, app as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'claim_id', b.claim_id, 'batch_id', b.id, 'ref', b.ref, 'report_no', s.report_no,
    'stage', case when t.id is not null then 'approved' when b.received_at is not null or s.received_at is not null then 'testing' else 'sent' end,
    'sent_at', b.submitted_at, 'received_at', coalesce(s.received_at, b.received_at),
    'post_to', (select coalesce(claim_address, lab_name) from lab_settings where org_id = b.org_id),
    'fee_ex_gst', (select claim_fee_ex_gst from lab_settings where org_id = b.org_id), 'detail', b.claim_detail,
    'report', case when t.id is null then null else jsonb_build_object(
      'approved_at', t.approved_at, 'approved_by', t.approved_by_name, 'version', t.version,
      'method', t.method, 'solvent', t.solvent, 'process', t.process, 'cycles', t.cycles,
      'shrink_warp', t.shrink_warp, 'shrink_weft', t.shrink_weft,
      'colour_change', t.colour_change, 'colour_change_note', t.colour_change_note,
      'colour_staining', t.colour_staining, 'colour_staining_note', t.colour_staining_note,
      'surface', t.surface, 'surface_note', t.surface_note, 'handle', t.handle, 'handle_note', t.handle_note,
      'delamination', t.delamination, 'delamination_note', t.delamination_note,
      'embellishment', t.embellishment, 'embellishment_note', t.embellishment_note,
      'visual_notes', t.visual_notes, 'care_text', t.care_text,
      'likely_cause', t.likely_cause, 'cause_reason', t.cause_reason,
      'photos', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'caption', p.caption) order by p.created_at), '[]')
                   from lab_photos p where p.sample_id = s.id and (p.test_id is null or p.test_id = t.id)),
      'disclaimer', (select disclaimer from lab_settings where org_id = b.org_id)) end
  ) order by b.submitted_at desc), '[]')
  from lab_batches b
  join lab_samples s on s.batch_id = b.id
  left join lateral (select * from lab_tests x where x.sample_id = s.id and x.status = 'approved' order by x.version desc limit 1) t on true
  where b.kind = 'claim' and b.consultant_business = consultant.lab_caller()
    and (p_claim_ids is null or b.claim_id = any(p_claim_ids));
$$;

revoke all on function consultant.lab_caller() from public, anon;
revoke all on function consultant.lab_claim_send(text, jsonb) from public, anon;
revoke all on function consultant.lab_claim_status(text[]) from public, anon;
grant execute on function consultant.lab_caller() to authenticated;
grant execute on function consultant.lab_claim_send(text, jsonb) to authenticated;
grant execute on function consultant.lab_claim_status(text[]) to authenticated;

-- The guard on lab_samples lets Lab staff and a brand's own client logins add samples. A Consultant business sends
-- a claim garment through consultant.lab_claim_send, so it may also INSERT a sample for its own lab_clients row
-- (never another business's, never an update).
create or replace function app.lab_guard_parent() returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  if is_platform_admin() then return new; end if;
  if new.org_id = any(lab_staff_org_ids()) or (tg_table_name = 'lab_samples' and new.client_id = any(lab_client_ids())) then
    return new;
  end if;
  if tg_table_name = 'lab_samples' and tg_op = 'INSERT' and exists (
       select 1 from lab_clients lc where lc.id = new.client_id and lc.consultant_business is not null
          and lc.consultant_business = nullif(consultant.my_access()->>'business_id', '')::uuid) then
    return new;
  end if;
  raise exception 'Not allowed.';
end $$;
