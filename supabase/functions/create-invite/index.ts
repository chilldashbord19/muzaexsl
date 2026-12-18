import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' });
  const token = req.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return reply(401, { error: 'Войдите в пространство' });
  const url = Deno.env.get('SUPABASE_URL')!;
  const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
  const caller = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: authError } = await caller.auth.getUser(token);
  if (authError || !user?.email_confirmed_at) return reply(401, { error: 'Недействительная сессия' });
  const { data: access } = await caller.from('atelier_access').select('role').eq('email', user.email!.toLowerCase()).maybeSingle();
  if (access?.role !== 'owner') return reply(403, { error: 'Приглашать может только владелец' });
  let email: string;
  try { email = String((await req.json()).email || '').trim().toLowerCase(); }
  catch { return reply(400, { error: 'Некорректный запрос' }); }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(400, { error: 'Укажите рабочую почту' });
  const { data: existing } = await caller.from('atelier_access').select('role').eq('email', email).maybeSingle();
  if (existing?.role === 'owner') return reply(400, { error: 'У владельца уже есть доступ' });
  if (!existing) {
    const { error } = await caller.from('atelier_access').insert({ email, role: 'member' });
    if (error) return reply(400, { error: 'Не удалось добавить доступ' });
  }
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await admin.auth.admin.generateLink({
    type: 'invite', email, options: { redirectTo: 'https://chilldashbord19.github.io/muzaexsl/' },
  });
  if (error || !data?.properties?.action_link) {
    return reply(409, { error: 'Ссылка не создана. Если аккаунт уже существует, участник может войти с прежним паролем.' });
  }
  return reply(200, { link: data.properties.action_link });
});
