-- lab_0004 Public entry points for the Consultant app (the consultant schema isn't exposed to the browser).
-- Same checks as consultant.lab_claim_send / lab_claim_status: a Consultant owner, admin or manager, their own business only.
create or replace function public.consultant_lab_send(p_claim_id text, p_detail jsonb) returns jsonb
language sql security invoker set search_path = '' as $$ select consultant.lab_claim_send(p_claim_id, p_detail) $$;
create or replace function public.consultant_lab_status(p_claim_ids text[] default null) returns jsonb
language sql security invoker set search_path = '' as $$ select consultant.lab_claim_status(p_claim_ids) $$;
revoke all on function public.consultant_lab_send(text, jsonb) from public, anon;
revoke all on function public.consultant_lab_status(text[]) from public, anon;
grant execute on function public.consultant_lab_send(text, jsonb) to authenticated;
grant execute on function public.consultant_lab_status(text[]) to authenticated;
