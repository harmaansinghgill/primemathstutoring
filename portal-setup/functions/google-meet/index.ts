// Prime Maths Tutoring: automatic Google Meet links (see google-meet.sql and README.md, "Google Meet").
//
// One Google account (connected once by an admin) holds the school calendar. For every intro call and
// every weekly lesson this function puts an event on that calendar with its own Google Meet link, and
// Google emails the invitations to the family, the student and the tutor.
//
// Who can call it:
//   POST {action:"connect"}            an admin, logged in: returns Google's sign-in page address
//   GET  ?code=...&state=...           Google, after the admin agrees: saves the connection
//   POST {action:"disconnect"}         an admin: removes the connection
//   POST {action:"sync"}               the scheduler (x-pmt-secret) or an admin: does everything waiting
//   POST {action:"intro", id}          the booking page, straight after booking: makes that call's link
//
// Secrets (Supabase dashboard: Edge Functions, then Secrets), entered by the account owner:
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET   from Google Cloud: APIs and Services, Credentials
import postgres from 'npm:postgres@3.4.5';

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 2 });
const PROJECT = 'https://ebakrrsdpwuhcdouiyep.supabase.co';
const REDIRECT = PROJECT + '/functions/v1/google-meet';
const PUBLIC_KEY = Deno.env.get('SUPABASE_ANON_KEY') || 'sb_publishable_Cphe2mLKw0igMh6O4Iqang_aR4lArXg';
const SITE = 'https://www.primemathstutoring.co.uk';
const TZ = 'Europe/London';
// The second one lets us set who can join a meeting without knocking (see meet-open.sql).
const MEET_SETTINGS = 'https://www.googleapis.com/auth/meetings.space.settings';
const SCOPES = 'openid email https://www.googleapis.com/auth/calendar.events ' + MEET_SETTINGS;
const CLIENT_ID = Deno.env.get('GOOGLE_CLIENT_ID') || '';
const CLIENT_SECRET = Deno.env.get('GOOGLE_CLIENT_SECRET') || '';
const CAL = 'https://www.googleapis.com/calendar/v3/calendars/';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const back = (result: string) => Response.redirect(`${SITE}/portal?go=lessons&google=${result}`, 302);
const first = (name: string) => (name || '').trim().split(/\s+/)[0] || '';

function sameSecret(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// The logged-in person, from the token the student area sends.
async function caller(req: Request): Promise<{ id: string; role: string } | null> {
  const auth = req.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const r = await fetch(PROJECT + '/auth/v1/user', { headers: { apikey: PUBLIC_KEY, Authorization: auth } });
  if (!r.ok) return null;
  const user = await r.json();
  if (!user?.id) return null;
  const [p] = await sql`select id, role from public.profiles where id = ${user.id}`;
  return p ? { id: p.id, role: p.role } : null;
}

// ---- Google ------------------------------------------------------------------------------------------
class GoogleGone extends Error {}

async function accessToken(): Promise<{ token: string; calendar: string; canOpen: boolean } | null> {
  const [c] = await sql`select refresh_token, calendar_id, can_open from public.google_connection where id = 1`;
  if (!c) return null;
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, refresh_token: c.refresh_token, grant_type: 'refresh_token' }),
  });
  const t = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (t.error === 'invalid_grant' || t.error === 'invalid_client' || t.error === 'unauthorized_client') {
      await sql`update public.google_connection set last_error = ${'Google said: ' + (t.error_description || t.error) + '. Reconnect Google in the Lessons tab.'} where id = 1`;
      throw new GoogleGone(t.error);
    }
    throw new Error('Google token: ' + (t.error_description || t.error || r.status));
  }
  return { token: t.access_token, calendar: c.calendar_id || 'primary', canOpen: !!c.can_open };
}

async function gcal(g: { token: string; calendar: string }, method: string, path: string, body?: unknown) {
  const r = await fetch(CAL + encodeURIComponent(g.calendar) + '/events' + path, {
    method,
    headers: { Authorization: 'Bearer ' + g.token, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (method === 'DELETE' && (r.status === 404 || r.status === 410)) return null;
  const data = r.status === 204 ? null : await r.json().catch(() => null);
  if (!r.ok) throw new Error('Google Calendar ' + r.status + ': ' + (data?.error?.message || ''));
  return data;
}

function meetOf(ev: any): string | null {
  if (ev?.hangoutLink) return ev.hangoutLink;
  const v = (ev?.conferenceData?.entryPoints || []).find((e: any) => e.entryPointType === 'video');
  return v?.uri || null;
}

// Create an event with a Meet link; if Google is still making the link, ask again once.
async function createWithMeet(g: { token: string; calendar: string }, body: Record<string, unknown>, requestId: string) {
  const ev = await gcal(g, 'POST', '?conferenceDataVersion=1&sendUpdates=all', {
    ...body,
    conferenceData: { createRequest: { requestId, conferenceSolutionKey: { type: 'hangoutsMeet' } } },
  });
  let link = meetOf(ev);
  if (!link) {
    await new Promise((res) => setTimeout(res, 1500));
    link = meetOf(await gcal(g, 'GET', '/' + encodeURIComponent(ev.id)));
  }
  return { id: ev.id as string, link };
}

// Set a meeting to "Open": anyone with the link goes straight in, whichever account they use, host there or not.
async function openMeeting(token: string, link: string) {
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch('https://meet.googleapis.com/v2/' + path, {
      method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
    });
    const data = await r.json().catch(() => null);
    if (!r.ok) throw new Error('Google Meet ' + r.status + ': ' + (data?.error?.message || ''));
    return data;
  };
  const code = new URL(link).pathname.slice(1);
  if (!/^[a-z]+(-[a-z]+)+$/.test(code)) throw new Error('Not a Google Meet link');
  let space = await call('GET', 'spaces/' + code);
  if (space?.config?.accessType !== 'OPEN') {
    space = await call('PATCH', space.name + '?updateMask=config.accessType', { config: { accessType: 'OPEN' } });
  }
  if (space?.config?.accessType !== 'OPEN') throw new Error('Google Meet did not open the meeting');
}

// Guests on an invitation. (The Google account that owns the calendar is left out: it's the host already. A tutor
// whose login is a different address is invited, even if they're the one who connected Google.)
const people = (...emails: (string | null | undefined)[]) =>
  [...new Set(emails.map((e) => (e || '').trim().toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)))].map((email) => ({ email }));

// ---- Intro calls -----------------------------------------------------------------------------------
const introDescription = (tutorFirst: string) =>
  `Your free 20 to 30 minute intro call with ${tutorFirst} from Prime Maths Tutoring.\n\n` +
  `Please click Yes on this invitation so we know you're coming.\n\n` +
  `Join with the Google Meet link in this invitation, from a laptop or tablet if you can, with a pen and paper ready.\n\n` +
  `Can't make it? Email hello@primemathstutoring.co.uk and we'll find another time.`;

async function introEvent(g: { token: string; calendar: string }, b: any) {
  const tutorFirst = first(b.tutor_name) || 'your tutor';
  const ev = await createWithMeet(g, {
    summary: `Free intro call: ${first(b.student_name) || 'new student'} with Prime Maths Tutoring`,
    description: introDescription(tutorFirst),
    start: { dateTime: new Date(b.starts_at).toISOString(), timeZone: TZ },
    end: { dateTime: new Date(b.ends_at).toISOString(), timeZone: TZ },
    attendees: people(b.email, b.tutor_email),
    guestsCanModify: false, guestsCanInviteOthers: false,
    reminders: { useDefault: false, overrides: [{ method: 'email', minutes: 24 * 60 }, { method: 'popup', minutes: 15 }] },
  }, 'intro-' + b.id);
  await sql`update public.intro_bookings set calendar_event_id = ${ev.id}, calendar_tutor_id = ${b.tutor_id}, meet_link = ${ev.link || ''}, meet_error = null,
    opened_at = null, open_tried_at = null where id = ${b.id}`;
  return ev.link;
}

// A call taken by another tutor: swap the tutor on the invitation (Google tells everyone; same Meet link).
async function moveIntro(g: { token: string; calendar: string }, b: any) {
  const path = '/' + encodeURIComponent(b.calendar_event_id);
  const ev = await gcal(g, 'GET', path);
  // Keep the family exactly as they are (so their Yes still counts); swap in the new tutor.
  const family = (b.email || '').trim().toLowerCase();
  const kept = (ev?.attendees || []).filter((a: any) => (a.email || '').toLowerCase() === family);
  const attendees = [...kept, ...people(kept.length ? null : b.email, b.tutor_email)];
  await gcal(g, 'PATCH', path + '?sendUpdates=all', {
    description: introDescription(first(b.tutor_name) || 'your tutor'),
    attendees,
  });
  await sql`update public.intro_bookings set calendar_tutor_id = ${b.tutor_id}, meet_error = null where id = ${b.id}`;
}

// deno-lint-ignore no-explicit-any
const introRows = (where: any) => sql`
  update public.intro_bookings i set calendar_claimed_at = now()
  from public.profiles t
  where t.id = i.tutor_id and i.id in (
    select id from public.intro_bookings
    where status = 'booked' and starts_at > now() and calendar_event_id is null
      and (calendar_claimed_at is null or calendar_claimed_at < now() - interval '5 minutes') ${where}
    order by starts_at limit 25 for update skip locked)
  returning i.*, case when lower(t.email) = (select lower(google_email) from public.google_connection where id = 1) then null else t.email end as tutor_email, t.full_name as tutor_name`;

// ---- Weekly lessons --------------------------------------------------------------------------------
const pad = (n: number) => String(n).padStart(2, '0');
function addDays(date: string, n: number) { const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function firstLesson(startsOn: string, weekday: number) {
  const d = new Date(startsOn + 'T12:00:00Z');
  return addDays(startsOn, (weekday - d.getUTCDay() + 7) % 7);
}
// Local UK wall-clock times; Google keeps them right across the clock changes.
function localTimes(date: string, start: string, minutes: number) {
  const [h, m] = start.split(':').map(Number);
  const s = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), h, m));
  const e = new Date(s.getTime() + minutes * 60000);
  const f = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00`;
  return { start: f(s), end: f(e) };
}

async function syncLesson(g: { token: string; calendar: string }, l: any) {
  const date = firstLesson(l.starts_on, l.weekday);
  const ended = l.status === 'ended';
  const endDate = ended ? (l.ended_on || new Date().toISOString().slice(0, 10)) : null;

  if (ended && (!l.calendar_event_id || endDate! <= date)) {
    // Ended before it started: remove it altogether.
    if (l.calendar_event_id) await gcal(g, 'DELETE', '/' + encodeURIComponent(l.calendar_event_id) + '?sendUpdates=all');
    await sql`update public.lessons set calendar_event_id = null, synced_at = now(), sync_error = null where id = ${l.id}`;
    return;
  }
  const t = localTimes(date, String(l.start_time).slice(0, 5), l.minutes);
  const subject = l.subject ? `${l.subject} lesson` : 'Maths lesson';
  const body = {
    summary: `${subject}: ${first(l.student_name)} with ${first(l.tutor_name)} (Prime Maths Tutoring)`,
    description: `Your weekly one-to-one lesson with ${first(l.tutor_name)}.\n\nJoin with the Google Meet link in this invitation. It's the same link every week.\n\n` +
      `Homework, slides and messages: ${SITE}/portal\nNeed to change the time? Message your tutor in the student area.`,
    start: { dateTime: t.start, timeZone: TZ },
    end: { dateTime: t.end, timeZone: TZ },
    recurrence: [endDate ? `RRULE:FREQ=WEEKLY;UNTIL=${endDate.replace(/-/g, '')}T000000Z` : 'RRULE:FREQ=WEEKLY'],
    attendees: people(l.student_email, l.parent_email, l.tutor_email),
    guestsCanModify: false, guestsCanInviteOthers: false,
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 30 }] },
  };
  if (l.calendar_event_id) {
    const ev = await gcal(g, 'PATCH', '/' + encodeURIComponent(l.calendar_event_id) + '?conferenceDataVersion=1&sendUpdates=all', body);
    await sql`update public.lessons set meet_link = coalesce(${meetOf(ev)}, meet_link), synced_at = now(), sync_error = null where id = ${l.id}`;
  } else {
    const ev = await createWithMeet(g, body, 'lesson-' + l.id + '-' + Date.now());
    await sql`update public.lessons set calendar_event_id = ${ev.id}, meet_link = ${ev.link}, synced_at = now(), sync_error = null, opened_at = null, open_tried_at = null where id = ${l.id}`;
  }
}

// ---- Let people straight in --------------------------------------------------------------------------
// Opens every lesson and upcoming intro call that isn't open yet. Also invites the tutor's own login if it was
// left off an older lesson, without emailing anyone. A failure is tried again ten minutes later.
async function openAll(g: { token: string; calendar: string; canOpen: boolean }, errors: string[]) {
  if (!g.canOpen) return 0;
  let opened = 0, failed = '';
  const lessons = await sql`
    update public.lessons l set open_tried_at = now() from public.profiles t
    where t.id = l.tutor_id and l.status = 'active' and l.meet_link <> '' and l.opened_at is null
      and (l.open_tried_at is null or l.open_tried_at < now() - interval '10 minutes')
    returning l.id, l.meet_link, l.calendar_event_id, case when lower(t.email) = (select lower(google_email) from public.google_connection where id = 1) then null else t.email end as tutor_email`;
  for (const l of lessons) {
    try {
      await openMeeting(g.token, l.meet_link);
      await sql`update public.lessons set opened_at = now() where id = ${l.id} and meet_link = ${l.meet_link}`;
      opened++;
    } catch (e) { failed = (e as Error).message; errors.push('open lesson ' + l.id + ': ' + failed); continue; }
    try {
      const add = people(l.tutor_email);
      if (!l.calendar_event_id || !add.length) continue;
      const path = '/' + encodeURIComponent(l.calendar_event_id), ev = await gcal(g, 'GET', path);
      const has = (ev?.attendees || []).some((a: any) => (a.email || '').toLowerCase() === add[0].email);
      if (!has) await gcal(g, 'PATCH', path + '?sendUpdates=none', { attendees: [...(ev?.attendees || []), ...add] });
    } catch (e) { errors.push('invite tutor ' + l.id + ': ' + (e as Error).message); }
  }
  const intros = await sql`
    update public.intro_bookings set open_tried_at = now()
    where status = 'booked' and ends_at > now() and meet_link <> '' and calendar_event_id is not null and opened_at is null
      and (open_tried_at is null or open_tried_at < now() - interval '10 minutes')
    returning id, meet_link`;
  for (const b of intros) {
    try {
      await openMeeting(g.token, b.meet_link);
      await sql`update public.intro_bookings set opened_at = now() where id = ${b.id} and meet_link = ${b.meet_link}`;
      opened++;
    } catch (e) { failed = (e as Error).message; errors.push('open intro ' + b.id + ': ' + failed); }
  }
  if (lessons.length || intros.length) await sql`update public.google_connection set open_error = ${failed || null} where id = 1`;
  return opened;
}

// ---- Everything waiting ----------------------------------------------------------------------------
async function syncAll() {
  const g = await accessToken();
  if (!g) return { connected: false };
  const done = { intros: 0, moved: 0, cancelled: 0, lessons: 0, opened: 0, errors: [] as string[] };

  for (const b of await introRows(sql``)) {
    try { await introEvent(g, b); done.intros++; }
    catch (e) { done.errors.push('intro ' + b.id + ': ' + (e as Error).message); await sql`update public.intro_bookings set meet_error = ${(e as Error).message} where id = ${b.id}`; }
  }
  const moved = await sql`select i.*, case when lower(t.email) = (select lower(google_email) from public.google_connection where id = 1) then null else t.email end as tutor_email, t.full_name as tutor_name
    from public.intro_bookings i join public.profiles t on t.id = i.tutor_id
    where i.status = 'booked' and i.starts_at > now() and i.calendar_event_id is not null
      and i.calendar_tutor_id is distinct from i.tutor_id
    order by i.starts_at limit 25`;
  for (const b of moved) {
    try { await moveIntro(g, b); done.moved++; }
    catch (e) {
      const msg = (e as Error).message;
      done.errors.push('move ' + b.id + ': ' + msg);
      // The invitation was deleted in Google: make a fresh one next time round.
      if (/Google Calendar (404|410)/.test(msg)) await sql`update public.intro_bookings set calendar_event_id = null, calendar_claimed_at = null where id = ${b.id}`;
      else await sql`update public.intro_bookings set meet_error = ${msg} where id = ${b.id}`;
    }
  }
  const cancelled = await sql`select id, calendar_event_id from public.intro_bookings
    where status = 'cancelled' and calendar_event_id is not null and starts_at > now() - interval '1 day' limit 25`;
  for (const b of cancelled) {
    try {
      await gcal(g, 'DELETE', '/' + encodeURIComponent(b.calendar_event_id) + '?sendUpdates=all');
      await sql`update public.intro_bookings set calendar_event_id = null where id = ${b.id}`;
      done.cancelled++;
    } catch (e) { done.errors.push('cancel ' + b.id + ': ' + (e as Error).message); }
  }
  const lessons = await sql`
    update public.lessons l set sync_claimed_at = now()
    from public.profiles s, public.profiles t
    where s.id = l.student_id and t.id = l.tutor_id and l.id in (
      select id from public.lessons where synced_at is null
        and (sync_claimed_at is null or sync_claimed_at < now() - interval '5 minutes')
      order by created_at limit 25 for update skip locked)
    returning l.*, l.starts_on::text as starts_on, l.ended_on::text as ended_on, l.start_time::text as start_time,
      s.email as student_email, s.full_name as student_name, s.parent_email, case when lower(t.email) = (select lower(google_email) from public.google_connection where id = 1) then null else t.email end as tutor_email, t.full_name as tutor_name`;
  for (const l of lessons) {
    try { await syncLesson(g, l); done.lessons++; }
    catch (e) { done.errors.push('lesson ' + l.id + ': ' + (e as Error).message); await sql`update public.lessons set sync_error = ${(e as Error).message} where id = ${l.id}`; }
  }
  done.opened = await openAll(g, done.errors);
  return { connected: true, ...done };
}

// ---- Requests --------------------------------------------------------------------------------------
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = new URL(req.url);

    // Google sends the admin back here after they agree (or say no).
    if (req.method === 'GET') {
      const state = url.searchParams.get('state') || '';
      const code = url.searchParams.get('code') || '';
      if (!state) return back('error');
      const [s] = await sql`delete from public.google_oauth_states where state = ${state} and created_at > now() - interval '15 minutes' returning user_id`;
      if (!s || !code) return back(url.searchParams.get('error') === 'access_denied' ? 'cancelled' : 'error');
      const r = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code, client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uri: REDIRECT, grant_type: 'authorization_code' }),
      });
      const t = await r.json().catch(() => ({}));
      if (!r.ok || !t.refresh_token) { console.error('token exchange', r.status, t.error, t.error_description); return back(t.refresh_token ? 'error' : 'norefresh'); }
      if (!String(t.scope || '').includes('calendar.events')) return back('noscope');
      let email: string | null = null;
      try { email = JSON.parse(atob(t.id_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email || null; } catch { /* not needed */ }
      const canOpen = String(t.scope).includes(MEET_SETTINGS);
      await sql`insert into public.google_connection (id, google_email, refresh_token, connected_by, connected_at, last_error, can_open, open_error)
        values (1, ${email}, ${t.refresh_token}, ${s.user_id}, now(), null, ${canOpen}, null)
        on conflict (id) do update set google_email = excluded.google_email, refresh_token = excluded.refresh_token,
          connected_by = excluded.connected_by, connected_at = now(), last_error = null,
          can_open = excluded.can_open, open_error = null`;
      // Try every link again straight away with the new permission.
      await sql`update public.lessons set open_tried_at = null where opened_at is null and open_tried_at is not null`;
      await sql`update public.intro_bookings set open_tried_at = null where opened_at is null and open_tried_at is not null and ends_at > now()`;
      return back(canOpen ? 'connected' : 'noopen');
    }

    if (req.method !== 'POST') return json({ error: 'Not allowed' }, 405);
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '');

    if (action === 'intro') {
      const id = String(body.id || '');
      if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: 'Bad id' }, 400);
      const [c] = await sql`select 1 from public.google_connection where id = 1 and last_error is null`;
      if (!c || !CLIENT_ID) return json({ meet_link: null });
      const rows = await introRows(sql`and id = ${id} and created_at > now() - interval '15 minutes'`);
      if (!rows.length) {
        const [b] = await sql`select meet_link from public.intro_bookings where id = ${id} and created_at > now() - interval '15 minutes' and calendar_event_id is not null`;
        return json({ meet_link: b?.meet_link || null });
      }
      const g = await accessToken();
      if (!g) return json({ meet_link: null });
      try { return json({ meet_link: (await introEvent(g, rows[0])) || null }); }
      catch (e) { await sql`update public.intro_bookings set meet_error = ${(e as Error).message} where id = ${id}`; return json({ meet_link: null }); }
    }

    if (action === 'sync') {
      const given = req.headers.get('x-pmt-secret') || '';
      let ok = false;
      if (given) {
        const [secret] = await sql`select decrypted_secret as value from vault.decrypted_secrets where name = 'pmt_meet_secret'`;
        ok = !!secret && sameSecret(given, secret.value);
      } else {
        const me = await caller(req);
        ok = !!me && (me.role === 'admin' || me.role === 'tutor');
      }
      if (!ok) return json({ error: 'Not allowed' }, 401);
      if (!CLIENT_ID || !CLIENT_SECRET) return json({ connected: false, error: 'The Google secrets are not set yet.' });
      return json(await syncAll());
    }

    const me = await caller(req);
    if (!me || me.role !== 'admin') return json({ error: 'Only an admin can do that.' }, 403);

    if (action === 'connect') {
      if (!CLIENT_ID || !CLIENT_SECRET) return json({ error: 'Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Supabase first (Edge Functions, then Secrets).' }, 400);
      const state = crypto.randomUUID() + crypto.randomUUID();
      await sql`insert into public.google_oauth_states (state, user_id) values (${state}, ${me.id})`;
      const q = new URLSearchParams({
        client_id: CLIENT_ID, redirect_uri: REDIRECT, response_type: 'code', scope: SCOPES,
        access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state,
      });
      return json({ url: 'https://accounts.google.com/o/oauth2/v2/auth?' + q });
    }

    if (action === 'disconnect') {
      const [c] = await sql`delete from public.google_connection where id = 1 returning refresh_token`;
      if (c) await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(c.refresh_token), { method: 'POST' }).catch(() => {});
      return json({ ok: true });
    }

    return json({ error: 'Unknown action' }, 400);
  } catch (e) {
    console.error(e);
    if (e instanceof GoogleGone) return json({ error: 'Google needs reconnecting.' }, 502);
    return json({ error: 'Something went wrong.' }, 500);
  }
});
