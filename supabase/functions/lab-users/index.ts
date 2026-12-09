// People for Hangr Lab. The caller must be a lab admin of the business (two-factor on).
// A person who already has a Hangr login (e.g. from Hangr Ops) is just given a lab role; anyone new is
// invited by email through Supabase Auth and lands on Hangr Lab to set a password and two-factor.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const URL_ = Deno.env.get('SUPABASE_URL')!, SRK = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const ROLES = ['admin', 'tester', 'client'];
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
type R = any;

async function allUsers(svc: R) {
  const out: R[] = [];
  for (let page = 1; page < 50; page++) {
    const { data, error } = await svc.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    out.push(...data.users); if (data.users.length < 200) break;
  }
  return out;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const svc = createClient(URL_, SRK);
  const user = createClient(URL_, ANON, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } } });
  let p: R = {}; try { p = await req.json(); } catch { /* empty */ }
  try {
    const { data: u } = await user.auth.getUser(); if (!u?.user) return json({ error: 'Sign in first.' }, 401);
    const org = String(p.org_id || '');
    const { data: admins } = await user.rpc('lab_admin_org_ids');
    if (!(admins || []).includes(org)) return json({ error: 'Only a lab admin can manage people (with two-factor on).' }, 403);
    const site = (String(p.site || '').startsWith('https://lab.hangr.au') || String(p.site || '').startsWith('https://davidhudson84.github.io/hangr-lab'))
      ? String(p.site).replace(/[?#].*$/, '') + '?set=1' : 'https://lab.hangr.au/?set=1';

    if (p.action === 'list') {
      const [{ data: mem }, users] = await Promise.all([svc.from('lab_members').select('*').eq('org_id', org), allUsers(svc)]);
      const byId = new Map(users.map((x: R) => [x.id, x]));
      return json({ members: (mem || []).map((m: R) => {
        const x: R = byId.get(m.user_id);
        return { ...m, email: x?.email, last_sign_in: x?.last_sign_in_at, confirmed: !!x?.email_confirmed_at,
          two_factor: (x?.factors || []).some((f: R) => f.status === 'verified') };
      }) });
    }

    if (p.action === 'invite') {
      const email = String(p.email || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) return json({ error: 'That isn’t an email address.' }, 400);
      if (!ROLES.includes(p.role)) return json({ error: 'Unknown role.' }, 400);
      if (p.role === 'client') {
        const { data: c } = await svc.from('lab_clients').select('id').eq('id', p.client_id).eq('org_id', org).maybeSingle();
        if (!c) return json({ error: 'Pick the client business.' }, 400);
      }
      const users = await allUsers(svc);
      let target: R = users.find((x: R) => String(x.email).toLowerCase() === email);
      let invited = false;
      if (!target) {
        const { data, error } = await svc.auth.admin.inviteUserByEmail(email, { redirectTo: site, data: { full_name: p.full_name || null } });
        if (error) return json({ error: error.message }, 400);
        target = data.user; invited = true;
      }
      const row = { user_id: target.id, org_id: org, role: p.role, client_id: p.role === 'client' ? p.client_id : null, full_name: p.full_name || null };
      const { error: ie } = await svc.from('lab_members').insert(row);
      if (ie && !String(ie.message).includes('duplicate')) return json({ error: ie.message }, 400);
      return json({ ok: true, invited, existing: !invited });
    }

    if (p.action === 'resend') {
      const { data: m } = await svc.from('lab_members').select('user_id').eq('id', p.member_id).eq('org_id', org).maybeSingle();
      if (!m) return json({ error: 'Not found.' }, 404);
      const { data: x } = await svc.auth.admin.getUserById(m.user_id);
      const email = x?.user?.email;
      if (!email) return json({ error: 'No email on that login.' }, 400);
      if (x.user.email_confirmed_at) {
        const { error } = await svc.auth.resetPasswordForEmail(email, { redirectTo: site });
        if (error) return json({ error: error.message }, 400);
      } else {
        const { error } = await svc.auth.admin.inviteUserByEmail(email, { redirectTo: site });
        if (error) return json({ error: error.message }, 400);
      }
      return json({ ok: true });
    }

    if (p.action === 'remove') {
      if (p.member_id) {
        const { data: m } = await svc.from('lab_members').select('user_id').eq('id', p.member_id).eq('org_id', org).maybeSingle();
        if (m?.user_id === u.user.id) return json({ error: 'You can’t remove yourself.' }, 400);
      }
      const { error } = await svc.from('lab_members').delete().eq('id', p.member_id).eq('org_id', org);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }
    return json({ error: 'Unknown action.' }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
