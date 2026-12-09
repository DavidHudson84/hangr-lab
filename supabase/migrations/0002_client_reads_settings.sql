-- clients see the lab's name, address and disclaimer on their reports
create policy client_read on public.lab_settings for select
  using (org_id in (select c.org_id from public.lab_clients c where c.id = any((select public.lab_client_ids())::uuid[])));
