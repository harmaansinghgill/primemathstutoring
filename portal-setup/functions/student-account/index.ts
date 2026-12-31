// Prime Maths Tutoring: a student's account, set up from their intro booking (see intro-accounts.sql).
//
// Who can call it: tutors and admins, logged in to the student area.
//   POST {action:"create", booking_id, login_email, parent_name?, parent_email?}
//        makes the login (no email is sent), fills in the student's card from the booking, links it,
//        and returns a temporary password to give the family
//   POST {action:"add", name, login_email, subject, year_group?, exam_board?, tutor_id?, pence?, parent_name?, parent_email?, notes?}
//        the same, for a student who didn't book an intro call on the website
//   POST {action:"password", student_id}   a new temporary password for a student
//   POST {action:"remove", booking_id}     deletes the account made from a booking, if it hasn't been
//                                         used yet (no lessons, homework, messages or payments)
//
// Making a login needs Supabase's admin key. It's provided to Edge Functions by Supabase itself
// (SUPABASE_SERVICE_ROLE_KEY) and is only ever read here, on Supabase's servers.
import postgres from 'npm:postgres@3.4.5';

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 2 });
const PROJECT = 'https://ebakrrsdpwuhcdouiyep.supabase.co';
const PUBLIC_KEY = Deno.env.get('SUPABASE_ANON_KEY') || 'sb_publishable_Cphe2mLKw0igMh6O4Iqang_aR4lArXg';
const ADMIN_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
class Refuse extends Error {}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function caller(req: Request) {
  const auth = req.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const r = await fetch(PROJECT + '/auth/v1/user', { headers: { apikey: PUBLIC_KEY, Authorization: auth } });
  if (!r.ok) return null;
  const user = await r.json();
  if (!user?.id) return null;
  const [p] = await sql`select id, role from public.profiles where id = ${user.id}`;
  return p || null;
}

// Supabase's own admin API for logins.
async function admin(method: string, path: string, body?: unknown) {
  const r = await fetch(PROJECT + '/auth/v1/admin/' + path, {
    method,
    headers: { apikey: ADMIN_KEY, Authorization: 'Bearer ' + ADMIN_KEY, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = String(data?.msg || data?.message || data?.error_description || data?.error || r.status);
    if (/already been registered|already exists/i.test(msg)) throw new Refuse('There\'s already an account with that email.');
    throw new Error('Supabase said: ' + msg);
  }
  return data;
}

// Easy to read out or type: three groups of four, with no 0/o or 1/l/i.
function tempPassword() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const s = Array.from(bytes, (b) => abc[b % abc.length]).join('');
  return s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8, 12);
}

// What the booking form's subject means for the student's card.
function fromSubject(subject: string): { subjects: string[]; pence: number | null; level: string } {
  const s = (subject || '').toLowerCase();
  const sciences = s.includes('combined science') ? ['science'] : ['biology', 'chemistry', 'physics'].filter((x) => s.includes(x));
  if (sciences.length) {
    const a = s.includes('a-level');
    return { subjects: sciences, pence: a ? 3000 : 2500, level: a ? 'A level' : 'GCSE' };
  }
  if (s.includes('further') && s.includes('a-level')) return { subjects: ['maths', 'further-maths'], pence: 3500, level: 'A level' };
  if (s.includes('further')) return { subjects: ['maths', 'further-maths'], pence: 2750, level: 'GCSE' };
  if (s.includes('a-level')) return { subjects: ['maths'], pence: 3000, level: 'A level' };
  if (s.includes('gcse') || s.includes('ks3')) return { subjects: ['maths'], pence: 2500, level: s.includes('ks3') ? 'KS3' : 'GCSE' };
  if (s.includes('science')) return { subjects: ['science'], pence: null, level: '' };
  return { subjects: ['maths'], pence: null, level: '' };
}

async function create(me: { id: string }, body: Record<string, unknown>) {
  const bookingId = String(body.booking_id || '');
  if (!UUID.test(bookingId)) throw new Refuse('Choose an intro call.');
  const [b] = await sql`select * from public.intro_bookings where id = ${bookingId}`;
  if (!b) throw new Refuse('That intro call wasn\'t found.');
  if (b.student_id) {
    const [p] = await sql`select id from public.profiles where id = ${b.student_id}`;
    if (p) throw new Refuse('This family already has an account.');
  }
  return await make(me, body, {
    name: String(b.student_name || ''), subject: b.subject, tutor: b.tutor_id, pence: null,
    note: ['From the intro booking: ' + [b.year_group, b.subject, b.exam_board && b.exam_board !== 'Not sure' ? b.exam_board : ''].filter(Boolean).join(', ') + '.',
      b.grades ? 'Grades: ' + b.grades + '.' : '', b.notes ? 'The family said: ' + b.notes : '', b.tutor_notes ? 'Notes from the call: ' + b.tutor_notes : ''],
    after: (id) => sql`update public.intro_bookings set student_id = ${id}, updated_at = now() where id = ${bookingId}`,
  });
}

// A student who didn't come through the booking page.
async function add(me: { id: string }, body: Record<string, unknown>) {
  const text = (k: string, max: number) => String(body[k] || '').trim().slice(0, max);
  if (!text('name', 120)) throw new Refuse('Add the student\'s name.');
  if (!text('subject', 60)) throw new Refuse('Choose what they\'re studying.');
  const tutor = text('tutor_id', 40);
  if (tutor) {
    const [t] = UUID.test(tutor) ? await sql`select id from public.profiles where id = ${tutor} and role in ('tutor', 'admin')` : [];
    if (!t) throw new Refuse('Choose a tutor.');
  }
  const pence = body.pence == null || body.pence === '' ? null : Number(body.pence);
  if (pence !== null && !(Number.isInteger(pence) && pence >= 0 && pence <= 100000)) throw new Refuse('The price should be a number of pounds, like 25.');
  return await make(me, body, {
    name: text('name', 120), subject: text('subject', 60), tutor: tutor || null, pence,
    note: [[text('year_group', 40), text('subject', 60), text('exam_board', 40)].filter(Boolean).join(', ') + '.', text('notes', 1000)],
  });
}

type New = { name: string; subject: string; tutor: string | null; pence: number | null; note: string[]; after?: (id: string) => Promise<unknown> };
async function make(me: { id: string }, body: Record<string, unknown>, n: New) {
  const email = String(body.login_email || '').trim().toLowerCase();
  if (!EMAIL.test(email)) throw new Refuse('Check the login email.');
  const [taken] = await sql`select id from auth.users where lower(email) = ${email}`;
  if (taken) throw new Refuse('There\'s already an account with that email.');
  const parentEmail = String(body.parent_email || '').trim().toLowerCase();
  if (parentEmail && !EMAIL.test(parentEmail)) throw new Refuse('Check the parent\'s email.');
  const parentName = String(body.parent_name || '').trim().slice(0, 120);
  const name = n.name.trim().slice(0, 120);

  const password = tempPassword();
  const user = await admin('POST', 'users', { email, password, email_confirm: true, user_metadata: { full_name: name } });
  const id = user.id || user.user?.id;
  if (!id) throw new Error('Supabase didn\'t return the new account.');
  try {
    const s = fromSubject(n.subject);
    await sql`update public.profiles set full_name = ${name}, role = 'student', subjects = ${s.subjects},
      tutor_id = ${n.tutor}, hourly_rate_pence = ${n.pence ?? s.pence}, parent_name = ${parentName}, parent_email = ${parentEmail},
      parent_updates = ${!!parentEmail} where id = ${id}`;
    await sql`insert into public.tutor_notes (student_id, notes, updated_by) values (${id}, ${n.note.filter(Boolean).join('\n')}, ${me.id})
      on conflict (student_id) do nothing`;
    if (n.after) await n.after(id);
  } catch (e) {
    await admin('DELETE', 'users/' + id).catch(() => {});
    throw e;
  }
  return { student_id: id, email, password };
}

async function newPassword(body: Record<string, unknown>) {
  const id = String(body.student_id || '');
  if (!UUID.test(id)) throw new Refuse('Choose a student.');
  const [p] = await sql`select id, email, role from public.profiles where id = ${id}`;
  if (!p || p.role !== 'student') throw new Refuse('Only a student\'s password can be changed here.');
  const password = tempPassword();
  await admin('PUT', 'users/' + id, { password });
  return { student_id: id, email: p.email, password };
}

async function remove(body: Record<string, unknown>) {
  const bookingId = String(body.booking_id || '');
  if (!UUID.test(bookingId)) throw new Refuse('Choose an intro call.');
  const [b] = await sql`select student_id from public.intro_bookings where id = ${bookingId}`;
  if (!b?.student_id) throw new Refuse('There\'s no account linked to this intro call.');
  const id = b.student_id;
  const [p] = await sql`select role from public.profiles where id = ${id}`;
  if (!p || p.role !== 'student') throw new Refuse('Only a student account can be deleted here.');
  const [used] = await sql`select
      exists (select 1 from public.lessons where student_id = ${id})
      or exists (select 1 from public.lesson_sessions where student_id = ${id})
      or exists (select 1 from public.submissions where student_id = ${id})
      or exists (select 1 from public.homework_students where student_id = ${id})
      or exists (select 1 from public.messages where student_id = ${id})
      or exists (select 1 from public.billing_accounts where student_id = ${id}) as used`;
  if (used.used) throw new Refuse('This account is already being used (lessons, homework, messages or payments), so it can\'t be deleted here.');
  await admin('DELETE', 'users/' + id);
  return { ok: true };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Not allowed' }, 405);
  try {
    const me = await caller(req);
    if (!me) return json({ error: 'Please log in again.' }, 401);
    if (me.role !== 'tutor' && me.role !== 'admin') return json({ error: 'Only tutors can do that.' }, 403);
    if (!ADMIN_KEY) return json({ error: 'The admin key isn\'t available to this function.' }, 500);
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '');
    if (action === 'create') return json(await create(me, body));
    if (action === 'add') return json(await add(me, body));
    if (action === 'password') return json(await newPassword(body));
    if (action === 'remove') return json(await remove(body));
    return json({ error: 'Unknown action' }, 400);
  } catch (e) {
    if (e instanceof Refuse) return json({ error: e.message }, 400);
    console.error(e);
    return json({ error: 'Something went wrong. ' + (e as Error).message }, 500);
  }
});
