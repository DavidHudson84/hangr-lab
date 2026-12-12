-- The test method was never set by the app, so every test (wet clean included) carried the
-- default 'Professional Dry Clean', which claim reports pass on to Hangr Consultant.
-- Set it from the solvent on every save. Approved reports are unaffected: their solvent can't
-- change, so the method stays the same and the approved-report lock still holds.
create or replace function app.lab_test_write()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'app'
as $function$
begin
  if tg_op = 'INSERT' then
    select org_id, client_id into new.org_id, new.client_id from lab_samples where id = new.sample_id;
    if new.laboratory is null then new.laboratory := (select default_laboratory from lab_settings where org_id = new.org_id); end if;
  else
    if old.status in ('approved','superseded') then
      if not (old.status = 'approved' and new.status = 'superseded'
              and (to_jsonb(new) - 'status' - 'updated_at') = (to_jsonb(old) - 'status' - 'updated_at')) then
        raise exception 'This report is approved and locked. Start a new version to change it.';
      end if;
    end if;
    new.org_id := old.org_id; new.client_id := old.client_id; new.sample_id := old.sample_id;
  end if;
  new.method := case when new.solvent = 'W' then 'Professional Wet Clean' else 'Professional Dry Clean' end;
  new.shrink_warp := app.lab_pct(new.warp_before, new.warp_after);
  new.shrink_weft := app.lab_pct(new.weft_before, new.weft_after);
  new.updated_at := now();
  return new;
end $function$;

-- Tests saved before this change.
update lab_tests set method = 'Professional Wet Clean'
 where solvent = 'W' and method <> 'Professional Wet Clean' and status not in ('approved','superseded');
