// Prime Maths Tutoring: sends notification emails, and the emails families get about their free intro call
// (a confirmation, a reminder the day before and one about an hour before; see intro-reminders.sql).
// The database schedule calls this every couple of minutes when something is waiting (see email-schedule.sql).
// Each person gets one email listing everything new for them, and parents get a copy of homework, reminders
// and marks if their child's tutor has turned that on. Emails go out through Resend (resend.com).
//
// Secrets this function uses (Supabase dashboard: Edge Functions, then Secrets):
//   RESEND_API_KEY   from resend.com. Without it, nothing is emailed (notifications still show in the student area).
//   EMAIL_FROM       optional, e.g. "Prime Maths Tutoring <notifications@primemathstutoring.co.uk>"
import postgres from 'npm:postgres@3.4.5';

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 1 });
const SITE = 'https://www.primemathstutoring.co.uk';
const FROM = Deno.env.get('EMAIL_FROM') || 'Prime Maths Tutoring <notifications@primemathstutoring.co.uk>';
const REPLY_TO = 'hello@primemathstutoring.co.uk';

type Row = {
  id: string; user_id: string; email: string; full_name: string; role: string; kind: string; title: string; body: string;
  homework_id: string | null; student_id: string | null; created_at: Date;
  parent_email: string; parent_name: string; parent_copy: boolean;
};
type Email = { to: string; subject: string; html: string; text: string; ids: string[] };
type Item = { title: string; body: string; url: string; button?: string };

const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
// Postgres array literal for a list of ids (they're UUIDs from the database, so no quoting is needed)
const idList = (ids: string[]) => '{' + ids.join(',') + '}';
const first = (name: string) => (name || '').trim().split(/\s+/)[0] || '';

function sameSecret(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Where each notification's button takes you in the student area
function link(r: Row) {
  if (r.kind === 'message') return `${SITE}/portal?go=messages${r.role === 'student' ? '' : '&s=' + r.student_id}`;
  if (r.kind === 'handed_in') return `${SITE}/portal?go=marking`;
  if (r.kind === 'lesson_check') return `${SITE}/portal?go=lessons`;
  if (r.kind === 'lesson_cancelled') return r.role === 'student' ? `${SITE}/portal` : `${SITE}/portal?go=lessons`;
  if (r.kind === 'account_review') return `${SITE}/portal?go=students`;
  if (r.kind === 'payment') return `${SITE}/portal?go=${r.role === 'student' ? 'payments' : 'lessons'}`;
  if (r.homework_id) return `${SITE}/portal?go=homework&hw=${r.homework_id}`;
  return `${SITE}/portal`;
}

function layout(heading: string, intro: string, items: Item[], footer: string, brand = 'Prime Maths Tutoring') {
  const blocks = items.map((it) => `
        <tr><td style="padding:0 0 14px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #E4E4E7;border-radius:10px;">
            <tr><td style="padding:16px 18px;">
              <p style="margin:0 0 4px 0;font-size:16px;font-weight:600;color:#18181B;">${esc(it.title)}</p>
              ${it.body ? `<p style="margin:0 0 12px 0;font-size:14px;line-height:1.5;color:#55565C;">${esc(it.body)}</p>` : ''}
              ${it.url ? `<a href="${esc(it.url)}" style="display:inline-block;background:#E8AE4A;color:#0A0A0B;text-decoration:none;font-weight:600;font-size:14px;padding:9px 16px;border-radius:999px;">${esc(it.button || 'Open in the student area')}</a>` : ''}
            </td></tr>
          </table>
        </td></tr>`).join('');
  return `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(heading)}</title></head>
<body style="margin:0;padding:0;background:#F4F4F5;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F4F5;">
    <tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
        <tr><td style="background:#0A0A0B;border-radius:12px 12px 0 0;padding:16px 20px;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td style="padding-right:12px;"><img src="${SITE}/images/logo-on-dark.png" width="40" height="40" alt="" style="display:block;border:0;"></td>
            <td style="color:#F4F4F2;font-size:17px;font-weight:600;">${brand}</td>
          </tr></table>
        </td></tr>
        <tr><td style="background:#FFFFFF;border-radius:0 0 12px 12px;padding:24px 20px 10px 20px;">
          <p style="margin:0 0 6px 0;font-size:20px;font-weight:600;color:#18181B;">${esc(heading)}</p>
          <p style="margin:0 0 18px 0;font-size:14px;line-height:1.5;color:#55565C;">${esc(intro)}</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${blocks}</table>
        </td></tr>
        <tr><td style="padding:16px 8px;font-size:12px;line-height:1.5;color:#71717A;text-align:center;">${footer}</td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

function plain(heading: string, intro: string, items: Item[], footer: string) {
  return [heading, '', intro, '', ...items.flatMap((it) => [it.title, it.body, it.url, '']), footer.replace(/<[^>]+>/g, '')].filter((l) => l !== undefined).join('\n');
}

// science: the people who only do science, so their emails say Prime Science Tutoring
function compose(rows: Row[], science: Set<string>): Email[] {
  const emails: Email[] = [];
  const byUser = new Map<string, Row[]>();
  for (const r of rows) byUser.set(r.user_id, [...(byUser.get(r.user_id) || []), r]);
  for (const list of byUser.values()) {
    const p = list[0];
    const brand = science.has(p.user_id) ? 'Prime Science Tutoring' : 'Prime Maths Tutoring';
    const items = list.map((r) => ({ title: r.title, body: r.body, url: link(r) }));
    const heading = items.length === 1 ? items[0].title : `${items.length} updates in your student area`;
    const intro = `Hi ${first(p.full_name) || 'there'}, here's what's new.`;
    const footer = `You're getting this because you have an account in the ${brand} student area. ` +
      `<a href="${SITE}/portal?go=settings" style="color:#71717A;">Choose which emails you get</a>.`;
    emails.push({ to: p.email, subject: heading, html: layout(heading, intro, items, footer, brand), text: plain(heading, intro, items, footer), ids: list.map((r) => r.id) });

    const forParent = list.filter((r) => r.parent_copy);
    if (forParent.length && p.parent_email) {
      const child = first(p.full_name) || 'your child';
      const pItems = forParent.map((r) => ({ title: r.title, body: r.body, url: `${SITE}/portal` }));
      const pHeading = `An update on ${child}'s homework`;
      const pIntro = `Hi${p.parent_name ? ' ' + first(p.parent_name) : ''}, here's the latest on ${child}'s homework with ${brand}.`;
      const pFooter = `You're getting this because ${esc(child)}'s tutor added you for updates. To stop them, reply to this email and let us know.`;
      emails.push({ to: p.parent_email, subject: pHeading, html: layout(pHeading, pIntro, pItems, pFooter, brand), text: plain(pHeading, pIntro, pItems, pFooter), ids: [] });
    }
  }
  return emails;
}

// ---- Intro call emails to families ------------------------------------------------------------------
// Science lessons and calls go out as Prime Science Tutoring; everything else is Prime Maths Tutoring.
const brandOf = (subject: string | null | undefined) => /biology|chemistry|physics|science/i.test(subject || '') ? 'Prime Science Tutoring' : 'Prime Maths Tutoring';
type Intro = { id: string; kind: 'confirm' | 'day' | 'hour'; starts_at: Date; student_name: string; parent_name: string; email: string; meet_link: string; tutor_name: string; subject: string };
const TZ = 'Europe/London';

// Claims every intro email that is due now and marks it as sent, so it can only ever go once.
// Each kind has a window (the same as intro_emails_due() in the database); outside it, it is skipped for good.
function claimIntros() {
  return sql`
    with due as (
      select b.id, case
        when b.email_confirm_at is null and b.created_at > now() - interval '2 days'
          and (b.meet_link <> '' or b.created_at < now() - interval '3 minutes') then 'confirm'
        when b.email_hour_at is null and b.starts_at <= now() + interval '75 minutes' and b.starts_at > now() + interval '10 minutes' then 'hour'
        when b.email_day_at is null and b.starts_at <= now() + interval '26 hours' and b.starts_at > now() + interval '3 hours'
          and b.created_at < now() - interval '3 hours' then 'day'
      end as kind
      from public.intro_bookings b
      where b.status = 'booked' and b.starts_at > now()
      for update skip locked
    ), marked as (
      update public.intro_bookings b set
        email_confirm_at = case when d.kind = 'confirm' then now() else b.email_confirm_at end,
        email_day_at = case when d.kind in ('day', 'hour') then coalesce(b.email_day_at, now()) else b.email_day_at end,
        email_hour_at = case when d.kind = 'hour' then now() else b.email_hour_at end
      from due d where d.id = b.id and d.kind is not null
      returning b.id, d.kind, b.starts_at, b.student_name, b.parent_name, b.email, b.meet_link, b.tutor_id, b.subject
    )
    select m.*, coalesce(p.full_name, '') as tutor_name from marked m left join public.profiles p on p.id = m.tutor_id` as unknown as Promise<Intro[]>;
}

function ukParts(d: Date) {
  const o: Record<string, string> = {};
  new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).forEach((p) => { o[p.type] = p.value; });
  const h = +o.hour, m = o.minute;
  return { weekday: o.weekday, date: `${o.weekday} ${o.day} ${o.month}`, key: `${o.year}-${o.month}-${o.day}`, time: `${h % 12 || 12}:${m}${h < 12 ? 'am' : 'pm'}` };
}

function introEmail(b: Intro): Email {
  const at = ukParts(new Date(b.starts_at));
  const child = first(b.student_name) || 'your child';
  const hi = `Hi ${first(b.parent_name) || 'there'}`;
  const tutor = first(b.tutor_name) || 'your tutor';
  const link = b.meet_link || '';
  const join: Item = link
    ? { title: `${at.date}, ${at.time} (UK time)`, body: '', url: link, button: 'Join on Google Meet' }
    : { title: `${at.date}, ${at.time} (UK time)`, body: 'We\'ll send you the Google Meet link before the call.', url: '' };
  const tomorrow = ukParts(new Date(Date.now() + 86400000)).key === at.key;
  const day = tomorrow ? 'tomorrow' : `on ${at.weekday}`;
  const brand = brandOf(b.subject);
  let subject: string, heading: string, intro: string, footer: string;
  if (b.kind === 'confirm') {
    subject = `Booked: ${child}'s free intro call, ${at.date} at ${at.time}`;
    heading = 'You\'re booked in';
    intro = `${hi}, thanks for booking a free intro call for ${child} with ${tutor} from ${brandOf(b.subject)}. It's a relaxed 20 to 30 minutes on Google Meet: ${tutor} will get to know ${child}, try a couple of questions together and suggest a plan.`;
    join.body = (join.body ? join.body + ' ' : '') + 'Please join from a laptop or tablet if you can, with a pen and paper ready.';
    footer = `You'll also get a Google Calendar invitation. Please click <strong>Yes</strong> on it so we know you're coming.<br>Can't make this time? Just reply to this email and we'll find another.`;
  } else if (b.kind === 'day') {
    subject = `${tomorrow ? 'Tomorrow' : 'On ' + at.weekday} at ${at.time}: ${child}'s free intro call`;
    heading = `See you ${day}`;
    intro = `${hi}, a quick reminder that ${child}'s free intro call with ${tutor} is ${day} at ${at.time} (UK time).`;
    join.body = (join.body ? join.body + ' ' : '') + `Join from a laptop or tablet if you can, with a pen and paper ready. If ${child} has a recent test or piece of homework, have it nearby.`;
    footer = 'Can\'t make it any more? Just reply to this email and we\'ll find a new time, so the slot can go to another family.';
  } else {
    subject = `Starting at ${at.time} today: ${child}'s free intro call`;
    heading = 'Starting soon';
    intro = `${hi}, ${child}'s free intro call with ${tutor} starts at ${at.time} today (UK time).`;
    join.body = (join.body ? join.body + ' ' : '') + 'Click the button a minute or two before. If Google Meet asks, allow your camera and microphone.';
    footer = 'Running late, or can\'t make it? Just reply to this email and let us know.';
  }
  footer += '<br>' + brand + ' &middot; <a href="https://www.primemathstutoring.co.uk" style="color:#71717A;">primemathstutoring.co.uk</a>';
  return { to: b.email, subject, html: layout(heading, intro, [join], footer, brand), text: plain(heading, intro, [join], footer.replace(/<br>/g, '\n').replace(/&middot;/g, '·')), ids: [] };
}

async function sendOne(key: string, e: Email) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: [e.to], reply_to: REPLY_TO, subject: e.subject, html: e.html, text: e.text }),
  });
  if (!res.ok) console.error('Resend error', res.status, await res.text());
  return res.ok;
}

// Intro emails: claimed and marked first, then sent. Without a Resend key they are marked and skipped,
// so the schedule stops asking; nothing old is sent later.
async function sendIntros(key: string | undefined) {
  const due = await claimIntros();
  if (!due.length) return { intro_emails: 0 };
  if (!key) return { intro_emails: 0, intro_skipped: due.length };
  let sent = 0;
  for (const [i, b] of due.entries()) {
    if (i) await new Promise((r) => setTimeout(r, 600));
    if (await sendOne(key, introEmail(b))) sent += 1;
  }
  return { intro_emails: sent, intro_failed: due.length - sent };
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  const given = req.headers.get('x-pmt-secret') || '';
  const [secret] = await sql`select decrypted_secret as value from vault.decrypted_secrets where name = 'pmt_email_secret'`;
  if (!secret || !given || !sameSecret(given, secret.value)) return json({ error: 'Not allowed' }, 401);

  const options = await req.json().catch(() => ({}));
  const dry = options && options.dry === true;
  const key = Deno.env.get('RESEND_API_KEY');
  const intros = dry ? {} : await sendIntros(key);
  const rows = (await sql`select * from public.claim_emails(${dry ? '0 seconds' : '1 minute'}::interval)`) as unknown as Row[];
  if (!rows.length) return json({ emails: 0, ...intros });
  const ids = rows.map((r) => r.id);
  const people = await sql`select id from public.profiles where id = any(${idList([...new Set(rows.map((r) => r.user_id))])}::uuid[])
    and cardinality(subjects) > 0 and subjects <@ array['biology', 'chemistry', 'physics', 'science']`;
  const emails = compose(rows, new Set(people.map((x) => x.id as string)));

  // A test run: show what would be sent, and leave everything waiting.
  if (dry) {
    await sql`update public.notifications set email_status = null where id = any(${idList(ids)}::uuid[])`;
    return json({ dry: true, emails: emails.map((e) => ({ to: e.to, subject: e.subject, text: e.text })) });
  }

  if (!key) {
    await sql`select public.finish_emails(${idList(ids)}::uuid[], 'not_configured')`;
    return json({ emails: 0, ...intros, note: 'RESEND_API_KEY is not set, so nothing was emailed' });
  }

  // One at a time, so one bad address (say, a mistyped parent email) can't hold up everyone else's.
  // Resend allows a couple of requests a second, so leave a short gap between them.
  let sent = 0;
  const failed: string[] = [];
  for (const [i, e] of emails.entries()) {
    if (i) await new Promise((r) => setTimeout(r, 600));
    if (await sendOne(key, e)) sent += 1;
    else failed.push(...e.ids);
  }
  const ok = ids.filter((id) => !failed.includes(id));
  if (ok.length) await sql`select public.finish_emails(${idList(ok)}::uuid[], 'sent')`;
  if (failed.length) await sql`select public.finish_emails(${idList(failed)}::uuid[], 'failed')`;
  return json({ emails: sent, failed: failed.length, ...intros });
});
