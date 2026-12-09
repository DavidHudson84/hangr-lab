// AI second opinion for Hangr Lab. Looks at the side-by-side photo (untested control half next to the
// cleaned half, grey card in frame) and suggests ratings and notes. It never sets a rating: the tester does.
// Needs the Edge Function secret ANTHROPIC_API_KEY; without it the screen says the check isn't switched on.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const URL_ = Deno.env.get('SUPABASE_URL')!, SRK = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const KEY = Deno.env.get('ANTHROPIC_API_KEY') || '';
const MODEL = Deno.env.get('LAB_AI_MODEL') || 'claude-sonnet-5-5';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

const PROMPT = `You are assisting a professional dry cleaner's fabric testing bench. The photo shows two pieces of the same fabric side by side:
the untested control and the piece after professional cleaning (the tester has said which side is which below). A grey card may be in frame for colour balance.
Compare them the way a textile tester uses the ISO 105 grey scales. Judge only what the photo shows; say so where the photo can't tell you (e.g. handle/feel).
Watch for lighting differences across the frame, shadows, glare or creases that could fool a colour judgement, and flag them.
Reply with JSON only, no prose around it:
{"colour_change_grade": number 1-5 in 0.5 steps or null, "colour_change_note": string,
 "surface": "pass"|"fail"|"unsure", "surface_note": string,
 "delamination": "pass"|"fail"|"unsure"|"na", "embellishment": "pass"|"fail"|"unsure"|"na",
 "photo_quality": "good"|"usable"|"retake", "photo_issues": [string],
 "summary": string (two sentences max, plain English for the tester)}`;

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const svc = createClient(URL_, SRK);
  const user = createClient(URL_, ANON, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } } });
  let p: any = {}; try { p = await req.json(); } catch { /* empty */ }
  try {
    const { data: u } = await user.auth.getUser(); if (!u?.user) return json({ error: 'Sign in first.' }, 401);
    // read through the caller's own login, so RLS decides whether they may see this test and photo
    const { data: t } = await user.from('lab_tests').select('id, org_id, status, sample_id').eq('id', p.test_id).maybeSingle();
    const { data: ph } = await user.from('lab_photos').select('id, path, sample_id').eq('id', p.photo_id).maybeSingle();
    if (!t || !ph || ph.sample_id !== t.sample_id) return json({ error: 'Not found.' }, 404);
    const { data: staff } = await user.rpc('lab_staff_org_ids');
    if (!(staff || []).includes(t.org_id)) return json({ error: 'Lab staff only.' }, 403);
    if (t.status === 'approved' || t.status === 'superseded') return json({ error: 'This report is approved and locked.' }, 400);
    if (!KEY) return json({ error: 'The AI check isn’t switched on yet (no Anthropic key on the server).', off: true }, 400);

    const { data: blob, error: de } = await svc.storage.from('lab').download(ph.path);
    if (de || !blob) return json({ error: 'Couldn’t read the photo.' }, 400);
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    const media = blob.type && blob.type.startsWith('image/') ? blob.type : 'image/jpeg';
    const side = p.control_side === 'right' ? 'The CONTROL (untested) piece is on the RIGHT; the cleaned piece is on the LEFT.'
      : 'The CONTROL (untested) piece is on the LEFT; the cleaned piece is on the RIGHT.';
    const extra = [p.fabric ? `Fabric: ${String(p.fabric).slice(0, 300)}` : '', p.measured ? `Measured colour difference from the photo: ${String(p.measured).slice(0, 200)}` : ''].filter(Boolean).join('\n');

    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 800, messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: media, data: btoa(bin) } },
        { type: 'text', text: `${PROMPT}\n\n${side}\n${extra}` }] }] }),
    });
    const out = await r.json();
    if (!r.ok) return json({ error: out?.error?.message || 'AI check failed.' }, 502);
    const text = (out.content || []).map((c: any) => c.text || '').join('');
    let ai: any; try { ai = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { ai = { summary: text.slice(0, 600) }; }
    ai = { ...ai, photo_id: ph.id, model: MODEL, at: new Date().toISOString() };
    await user.from('lab_tests').update({ ai }).eq('id', t.id);
    return json({ ok: true, ai });
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
