// Supabase Edge Function named: manage-employee
// Creates or removes employee logins. Only dispatch ranks can call it.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const DISPATCH = ['owner', 'ops', 'hr', 'manager', 'fleet'];
const RANKS = [...DISPATCH, 'trainer', 'staff'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
    const { data: { user } } = await caller.auth.getUser();
    if (!user) return json({ error: 'Not signed in' }, 401);

    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: me } = await admin.from('employees').select('rank').eq('id', user.id).maybeSingle();
    if (!me || !DISPATCH.includes(me.rank)) return json({ error: 'Not allowed' }, 403);

    const b = await req.json();
    if (b.action === 'delete') {
      if (b.id === user.id) return json({ error: 'You cannot remove yourself' }, 400);
      const { error } = await admin.auth.admin.deleteUser(b.id);
      return error ? json({ error: error.message }, 400) : json({ ok: true });
    }
    if (!RANKS.includes(b.rank)) return json({ error: 'Invalid rank' }, 400);
    const { data, error } = await admin.auth.admin.createUser({ email: b.email, password: b.password, email_confirm: true });
    if (error) return json({ error: error.message }, 400);
    const { error: e2 } = await admin.from('employees').insert({ id: data.user.id, name: b.name, rank: b.rank });
    if (e2) { await admin.auth.admin.deleteUser(data.user.id); return json({ error: e2.message }, 400); }
    return json({ ok: true });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
