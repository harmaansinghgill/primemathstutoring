// Prime Maths Tutoring: automatic Google Meet links (see google-meet.sql and README.md, "Google Meet").
//
// For every intro call and every weekly lesson this function puts an event on a Google calendar with its own
// Google Meet link, and Google emails the invitations. A tutor who has connected their own Google account hosts
// their calls on it (see meet-hosts.sql). Everyone else's go on the main account, connected once by an admin.
//
// Who can call it:
//   POST {action:"connect"}            an admin, logged in: returns Google's sign-in page address
//   GET  ?code=...&state=...           Google, after the admin agrees: saves the connection
//   POST {action:"connect-mine"}       a tutor: the same, for their own account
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

// Whose calendar: the main account (owner null) or a tutor's own.
type Host = { token: string; calendar: string; canOpen: boolean; email: string; owner: string | null };

async function hostOf(owner: string | null): Promise<Host | null> {
  const [c] = owner
    ? await sql`select refresh_token, 'primary' as calendar_id, can_open, google_email from public.tutor_google where tutor_id = ${owner}`
    : await sql`select refresh_token, calendar_id, can_open, google_email from public.google_connection where id = 1`;
  if (!c) return null;
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, refresh_token: c.refresh_token, grant_type: 'refresh_token' }),
  });
  const t = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (t.error === 'invalid_grant' || t.error === 'invalid_client' || t.error === 'unauthorized_client') {
      const why = 'Google said: ' + (t.error_description || t.error) + '. Reconnect Google in the Lessons tab.';
      if (owner) await sql`update public.tutor_google set last_error = ${why} where tutor_id = ${owner}`;
      else await sql`update public.google_connection set last_error = ${why} where id = 1`;
      throw new GoogleGone(t.error);
    }
    throw new Error('Google token: ' + (t.error_description || t.error || r.status));
  }
  return { token: t.access_token, calendar: c.calendar_id || 'primary', canOpen: !!c.can_open, email: (c.google_email || '').toLowerCase(), owner };
}

// One run's connections, so each account is only asked for a token once.
class Hosts {
  private got = new Map<string, Promise<Host | null>>();
  get(owner: string | null) {
    const k = owner || '';
    if (!this.got.has(k)) this.got.set(k, hostOf(owner));
    return this.got.get(k)!;
  }
  // The account that should host this tutor's calls: their own if it works, otherwise the main one.
  async forTutor(tutorId: string): Promise<Host> {
    const [w] = await sql`select public.google_owner_for(${tutorId}) as owner`;
    if (w?.owner) {
      try { const own = await this.get(w.owner); if (own) return own; }
      catch (e) { if (!(e instanceof GoogleGone)) throw e; }
    }
    const main = await this.get(null);
    if (!main) throw new Error('Google is not connected');
    return main;
  }
  async must(owner: string | null): Promise<Host> {
    const h = await this.get(owner);
    if (!h) throw new Error('That Google account is no longer connected');
    return h;
  }
}
// The tutor's address for the invitation, or nothing if they're the host.
const tutorGuest = (h: Host, tutorId: string, email: string | null) =>
  h.owner === tutorId || (email || '').toLowerCase() === h.email ? null : email;
// Take a call off the calendar it used to be on. If that fails, the new link still stands.
async function removeOld(hosts: Hosts, owner: string | null, eventId: string) {
  try { await gcal(await hosts.must(owner), 'DELETE', '/' + encodeURIComponent(eventId) + '?sendUpdates=all'); }
  catch (e) { console.error('old event', eventId, (e as Error).message); }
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

// Guests on an invitation. (The host is left out: see tutorGuest.)
const people = (...emails: (string | null | undefined)[]) =>
  [...new Set(emails.map((e) => (e || '').trim().toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)))].map((email) => ({ email }));

// ---- Intro calls -----------------------------------------------------------------------------------
// Science lessons and calls go out as Prime Science Tutoring; everything else is Prime Maths Tutoring.
const brandOf = (subject: string | null | undefined) => /biology|chemistry|physics|science/i.test(subject || '') ? 'Prime Science Tutoring' : 'Prime Maths Tutoring';
const introDescription = (tutorFirst: string, subject: string) =>
  `Your free 20 to 30 minute intro call with ${tutorFirst} from ${brandOf(subject)}.\n\n` +
  `Please click Yes on this invitation so we know you're coming.\n\n` +
  `Join with the Google Meet link in this invitation, from a laptop or tablet if you can, with a pen and paper ready.\n\n` +
  `Can't make it? Email hello@primemathstutoring.co.uk and we'll find another time.`;

async function introEvent(g: Host, b: any) {
  const tutorFirst = first(b.tutor_name) || 'your tutor';
  const ev = await createWithMeet(g, {
    summary: `Free intro call: ${first(b.student_name) || 'new student'} with ${brandOf(b.subject)}`,
    description: introDescription(tutorFirst, b.subject),
    start: { dateTime: new Date(b.starts_at).toISOString(), timeZone: TZ },
    end: { dateTime: new Date(b.ends_at).toISOString(), timeZone: TZ },
    attendees: people(b.email, tutorGuest(g, b.tutor_id, b.tutor_email)),
    guestsCanModify: false, guestsCanInviteOthers: false,
    reminders: { useDefault: false, overrides: [{ method: 'email', minutes: 24 * 60 }, { method: 'popup', minutes: 15 }] },
  }, 'intro-' + b.id + '-' + Date.now());
  await sql`update public.intro_bookings set calendar_event_id = ${ev.id}, calendar_tutor_id = ${b.tutor_id}, meet_link = ${ev.link || ''}, meet_error = null,
    google_owner = ${g.owner}, opened_at = null, open_tried_at = null where id = ${b.id}`;
  return ev.link;
}

// A call taken by another tutor: swap the tutor on the invitation (Google tells everyone; same Meet link).
// If the new tutor hosts on a different account, the family gets a new invitation with a new link instead.
async function moveIntro(hosts: Hosts, b: any) {
  const g = await hosts.forTutor(b.tutor_id);
  if (g.owner !== (b.google_owner || null)) {
    await introEvent(g, b);
    await removeOld(hosts, b.google_owner || null, b.calendar_event_id);
    return;
  }
  if (b.calendar_tutor_id === b.tutor_id) return; // nothing has changed after all
  const path = '/' + encodeURIComponent(b.calendar_event_id);
  const ev = await gcal(g, 'GET', path);
  // Keep the family exactly as they are (so their Yes still counts); swap in the new tutor.
  const family = (b.email || '').trim().toLowerCase();
  const kept = (ev?.attendees || []).filter((a: any) => (a.email || '').toLowerCase() === family);
  const attendees = [...kept, ...people(kept.length ? null : b.email, tutorGuest(g, b.tutor_id, b.tutor_email))];
  await gcal(g, 'PATCH', path + '?sendUpdates=all', {
    description: introDescription(first(b.tutor_name) || 'your tutor', b.subject),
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
  returning i.*, t.email as tutor_email, t.full_name as tutor_name`;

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

async function syncLesson(hosts: Hosts, l: any) {
  const was: string | null = l.google_owner || null;
  // Wrong calendar (the tutor changed, or has just connected their own Google): make it again on the right one.
  const right = !l.calendar_event_id || l.wrong_host ? await hosts.forTutor(l.tutor_id) : null;
  const moving = !!right && !!l.calendar_event_id && l.status !== 'ended' && right.owner !== was;
  const g = right && (moving || !l.calendar_event_id) ? right : await hosts.must(was);
  const today = new Date().toISOString().slice(0, 10);
  const date = firstLesson(!l.calendar_event_id || moving ? (l.starts_on > today ? l.starts_on : today) : l.starts_on, l.weekday);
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
    summary: `${subject}: ${first(l.student_name)} with ${first(l.tutor_name)} (${brandOf(l.subject)})`,
    description: `Your weekly one-to-one lesson with ${first(l.tutor_name)}.\n\nJoin with the Google Meet link in this invitation. It's the same link every week.\n\n` +
      `Homework, slides and messages: ${SITE}/portal\nNeed to change the time? Message your tutor in the student area.`,
    start: { dateTime: t.start, timeZone: TZ },
    end: { dateTime: t.end, timeZone: TZ },
    recurrence: [endDate ? `RRULE:FREQ=WEEKLY;UNTIL=${endDate.replace(/-/g, '')}T000000Z` : 'RRULE:FREQ=WEEKLY'],
    attendees: people(l.student_email, l.parent_email, tutorGuest(g, l.tutor_id, l.tutor_email)),
    guestsCanModify: false, guestsCanInviteOthers: false,
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 30 }] },
  };
  if (l.calendar_event_id && !moving) {
    const ev = await gcal(g, 'PATCH', '/' + encodeURIComponent(l.calendar_event_id) + '?conferenceDataVersion=1&sendUpdates=all', body);
    await sql`update public.lessons set meet_link = coalesce(${meetOf(ev)}, meet_link), synced_at = now(), sync_error = null where id = ${l.id}`;
  } else {
    const ev = await createWithMeet(g, body, 'lesson-' + l.id + '-' + Date.now());
    await sql`update public.lessons set calendar_event_id = ${ev.id}, meet_link = ${ev.link}, synced_at = now(), sync_error = null,
      google_owner = ${g.owner}, opened_at = null, open_tried_at = null where id = ${l.id}`;
    if (moving) await removeOld(hosts, was, l.calendar_event_id);
  }
}

// ---- Let people straight in --------------------------------------------------------------------------
// Opens every lesson and upcoming intro call that isn't open yet. Also invites the tutor's own login if it was
// left off an older lesson, without emailing anyone. A failure is tried again ten minutes later.
async function openAll(hosts: Hosts, errors: string[]) {
  let opened = 0;
  const result = new Map<string | null, string>(); // each account, and what went wrong last ('' if nothing did)
  const lessons = await sql`
    update public.lessons l set open_tried_at = now() from public.profiles t
    where t.id = l.tutor_id and l.status = 'active' and l.meet_link <> '' and l.opened_at is null
      and (l.open_tried_at is null or l.open_tried_at < now() - interval '10 minutes') and public.google_can_open(l.google_owner)
    returning l.id, l.meet_link, l.calendar_event_id, l.google_owner, l.tutor_id, t.email as tutor_email`;
  for (const l of lessons) {
    let g: Host;
    if (!result.has(l.google_owner)) result.set(l.google_owner, '');
    try {
      g = await hosts.must(l.google_owner);
      await openMeeting(g.token, l.meet_link);
      await sql`update public.lessons set opened_at = now() where id = ${l.id} and meet_link = ${l.meet_link}`;
      opened++;
    } catch (e) { result.set(l.google_owner, (e as Error).message); errors.push('open lesson ' + l.id + ': ' + (e as Error).message); continue; }
    try {
      const add = people(tutorGuest(g, l.tutor_id, l.tutor_email));
      if (!l.calendar_event_id || !add.length) continue;
      const path = '/' + encodeURIComponent(l.calendar_event_id), ev = await gcal(g, 'GET', path);
      const has = (ev?.attendees || []).some((a: any) => (a.email || '').toLowerCase() === add[0].email);
      if (!has) await gcal(g, 'PATCH', path + '?sendUpdates=none', { attendees: [...(ev?.attendees || []), ...add] });
    } catch (e) { errors.push('invite tutor ' + l.id + ': ' + (e as Error).message); }
  }
  const intros = await sql`
    update public.intro_bookings set open_tried_at = now()
    where status = 'booked' and ends_at > now() and meet_link <> '' and calendar_event_id is not null and opened_at is null
      and (open_tried_at is null or open_tried_at < now() - interval '10 minutes') and public.google_can_open(google_owner)
    returning id, meet_link, google_owner`;
  for (const b of intros) {
    if (!result.has(b.google_owner)) result.set(b.google_owner, '');
    try {
      await openMeeting((await hosts.must(b.google_owner)).token, b.meet_link);
      await sql`update public.intro_bookings set opened_at = now() where id = ${b.id} and meet_link = ${b.meet_link}`;
      opened++;
    } catch (e) { result.set(b.google_owner, (e as Error).message); errors.push('open intro ' + b.id + ': ' + (e as Error).message); }
  }
  for (const [owner, why] of result) {
    if (owner) await sql`update public.tutor_google set open_error = ${why || null} where tutor_id = ${owner}`;
    else await sql`update public.google_connection set open_error = ${why || null} where id = 1`;
  }
  return opened;
}

// ---- Everything waiting ----------------------------------------------------------------------------
async function syncAll() {
  const hosts = new Hosts();
  if (!await hosts.get(null)) return { connected: false };
  const done = { intros: 0, moved: 0, cancelled: 0, lessons: 0, opened: 0, errors: [] as string[] };

  for (const b of await introRows(sql``)) {
    try { await introEvent(await hosts.forTutor(b.tutor_id), b); done.intros++; }
    catch (e) { done.errors.push('intro ' + b.id + ': ' + (e as Error).message); await sql`update public.intro_bookings set meet_error = ${(e as Error).message} where id = ${b.id}`; }
  }
  const moved = await sql`select i.*, t.email as tutor_email, t.full_name as tutor_name
    from public.intro_bookings i join public.profiles t on t.id = i.tutor_id
    where i.status = 'booked' and i.starts_at > now() and i.calendar_event_id is not null
      and (i.calendar_tutor_id is distinct from i.tutor_id
        or (public.google_wrong_host(i.google_owner, i.tutor_id) and i.starts_at > now() + interval '1 hour'))
    order by i.starts_at limit 25`;
  for (const b of moved) {
    try { await moveIntro(hosts, b); done.moved++; }
    catch (e) {
      const msg = (e as Error).message;
      done.errors.push('move ' + b.id + ': ' + msg);
      // The invitation was deleted in Google: make a fresh one next time round.
      if (/Google Calendar (404|410)/.test(msg)) await sql`update public.intro_bookings set calendar_event_id = null, calendar_claimed_at = null where id = ${b.id}`;
      else await sql`update public.intro_bookings set meet_error = ${msg} where id = ${b.id}`;
    }
  }
  const cancelled = await sql`select id, calendar_event_id, google_owner from public.intro_bookings
    where status = 'cancelled' and calendar_event_id is not null and starts_at > now() - interval '1 day' limit 25`;
  for (const b of cancelled) {
    try {
      await gcal(await hosts.must(b.google_owner), 'DELETE', '/' + encodeURIComponent(b.calendar_event_id) + '?sendUpdates=all');
      await sql`update public.intro_bookings set calendar_event_id = null where id = ${b.id}`;
      done.cancelled++;
    } catch (e) { done.errors.push('cancel ' + b.id + ': ' + (e as Error).message); }
  }
  const lessons = await sql`
    update public.lessons l set sync_claimed_at = now()
    from public.profiles s, public.profiles t
    where s.id = l.student_id and t.id = l.tutor_id and l.id in (
      select id from public.lessons where (synced_at is null or (status = 'active' and public.google_wrong_host(google_owner, tutor_id)
          and not public.lesson_soon(weekday, start_time, minutes)))
        and (sync_claimed_at is null or sync_claimed_at < now() - interval '5 minutes')
      order by created_at limit 25 for update skip locked)
    returning l.*, public.google_wrong_host(l.google_owner, l.tutor_id) as wrong_host, l.starts_on::text as starts_on, l.ended_on::text as ended_on, l.start_time::text as start_time,
      s.email as student_email, s.full_name as student_name, s.parent_email, t.email as tutor_email, t.full_name as tutor_name`;
  for (const l of lessons) {
    try { await syncLesson(hosts, l); done.lessons++; }
    catch (e) { done.errors.push('lesson ' + l.id + ': ' + (e as Error).message); await sql`update public.lessons set sync_error = ${(e as Error).message} where id = ${l.id}`; }
  }
  done.opened = await openAll(hosts, done.errors);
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
      const [s] = await sql`delete from public.google_oauth_states where state = ${state} and created_at > now() - interval '15 minutes' returning user_id, kind`;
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
      if (s.kind === 'tutor') {
        await sql`insert into public.tutor_google (tutor_id, google_email, refresh_token, can_open)
          values (${s.user_id}, ${email}, ${t.refresh_token}, ${canOpen})
          on conflict (tutor_id) do update set google_email = excluded.google_email, refresh_token = excluded.refresh_token,
            can_open = excluded.can_open, connected_at = now(), last_error = null, open_error = null`;
        // Their lessons are made on their calendar at the next two-minute check, sooner than a failed try would be repeated.
        await sql`update public.lessons set sync_claimed_at = null, open_tried_at = null where tutor_id = ${s.user_id}`;
        return back(canOpen ? 'mine' : 'mine-noopen');
      }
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
      try { return json({ meet_link: (await introEvent(await new Hosts().forTutor(rows[0].tutor_id), rows[0])) || null }); }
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
    const mine = action === 'connect-mine' && (me?.role === 'tutor' || me?.role === 'admin');
    if (!me || (me.role !== 'admin' && !mine)) return json({ error: 'Only an admin can do that.' }, 403);

    if (action === 'connect' || mine) {
      if (!CLIENT_ID || !CLIENT_SECRET) return json({ error: 'Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Supabase first (Edge Functions, then Secrets).' }, 400);
      const state = crypto.randomUUID() + crypto.randomUUID();
      await sql`insert into public.google_oauth_states (state, user_id, kind) values (${state}, ${me.id}, ${mine ? 'tutor' : 'school'})`;
      const q = new URLSearchParams({
        client_id: CLIENT_ID, redirect_uri: REDIRECT, response_type: 'code', scope: SCOPES,
        access_type: 'offline', prompt: 'select_account consent', include_granted_scopes: 'true', state,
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
