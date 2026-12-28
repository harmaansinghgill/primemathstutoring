// Prime Maths Tutoring: paying for lessons with Stripe (see payments.sql and README.md, "Payments").
//
// Card and bank details never touch our website: families enter them on Stripe's own page (Checkout).
// We only keep what Stripe tells us back: "Direct Debit, account ending 2345", and whether each lesson
// has been paid.
//
// Who can call it:
//   POST {action:"setup", student_id?}   a student (for themselves) or a tutor (for any student): returns
//                                         the address of Stripe's secure page for setting up payments
//   GET  ?done=cs_...                    Stripe, when the family has finished: saves it, shows "thank you"
//   POST {action:"run"}                  the scheduler (x-pmt-secret): charges lessons an hour after they're marked as happened (or late cancellations),
//                                         and checks on Direct Debits still going through
//   POST {action:"refund", session_id}   an admin: refunds a paid lesson
//   POST {action:"charge", session_id}   an admin: charges one marked lesson now, without waiting the hour
//   POST {action:"retry", session_id}    an admin: tries a failed payment again at the next run
//   POST {action:"info"}                 anyone: whether Stripe is in test mode
//
// Secret (Supabase dashboard: Edge Functions, then Secrets), entered by the account owner:
//   STRIPE_SECRET_KEY   from Stripe: Developers, then API keys (sk_test_... while testing, sk_live_... after)
import postgres from 'npm:postgres@3.4.5';

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 2 });
const PROJECT = 'https://ebakrrsdpwuhcdouiyep.supabase.co';
const SELF = PROJECT + '/functions/v1/payments';
const PUBLIC_KEY = Deno.env.get('SUPABASE_ANON_KEY') || 'sb_publishable_Cphe2mLKw0igMh6O4Iqang_aR4lArXg';
const SITE = 'https://www.primemathstutoring.co.uk';
const KEY = Deno.env.get('STRIPE_SECRET_KEY') || '';
const MODE = KEY.startsWith('sk_live_') || KEY.startsWith('rk_live_') ? 'live' : KEY ? 'test' : null;
const LIVE = MODE === 'live';

// Details saved with the sandbox key mean nothing to the live key. Once live, forget them, so those
// families see "Set up payments" again. (Live details are never removed while testing: they're just skipped.)
async function dropTestDetails() {
  if (LIVE) await sql`delete from public.billing_accounts where not livemode`;
}

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const first = (name: string) => (name || '').trim().split(/\s+/)[0] || '';

function sameSecret(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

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

// ---- Stripe ------------------------------------------------------------------------------------------
class StripeError extends Error { code = ''; }

// Stripe takes form-encoded bodies with nested keys: metadata[student_id]=..., expand[0]=...
function form(obj: Record<string, unknown>, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((x, i) => (typeof x === 'object' ? form(x as Record<string, unknown>, `${key}[${i}]`, out) : out.append(`${key}[${i}]`, String(x))));
    else if (typeof v === 'object') form(v as Record<string, unknown>, key, out);
    else out.append(key, String(v));
  }
  return out;
}

// deno-lint-ignore no-explicit-any
async function stripe(method: 'GET' | 'POST', path: string, params: Record<string, unknown> = {}, idem?: string): Promise<any> {
  const query = method === 'GET' && Object.keys(params).length ? '?' + form(params) : '';
  const r = await fetch('https://api.stripe.com/v1/' + path + query, {
    method,
    headers: {
      Authorization: 'Bearer ' + KEY,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Stripe-Version': '2024-06-20',
      ...(idem ? { 'Idempotency-Key': idem } : {}),
    },
    body: method === 'POST' ? form(params).toString() : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new StripeError(data?.error?.message || 'Stripe said no (' + r.status + ')');
    e.code = data?.error?.decline_code || data?.error?.code || '';
    throw e;
  }
  return data;
}

// Tell a student's tutor and the admins about something.
async function tellStaff(studentId: string, title: string, body: string, dedupe: string) {
  const staff = await sql`select id from public.profiles where role = 'admin'
    or id = (select tutor_id from public.profiles where id = ${studentId})`;
  for (const s of staff) await sql`select public.notify(${s.id}, 'payment', ${title}, ${body}, null, ${studentId}, ${dedupe + ':' + s.id})`;
}

// ---- Setting up payments -----------------------------------------------------------------------------
async function setupLink(studentId: string) {
  const [p] = await sql`select id, email, full_name, parent_email, parent_name, role from public.profiles where id = ${studentId}`;
  if (!p || p.role !== 'student') throw new Error('Not a student.');
  await dropTestDetails();
  let [b] = await sql`select * from public.billing_accounts where student_id = ${studentId}`;
  if (b && b.livemode !== LIVE) throw new Error('This family set up payments with the live Stripe account. Switch back to the live key to change it.');
  // If the family's Stripe record was deleted in the Stripe dashboard (and payments aren't set up yet), start a new one.
  let fresh = false;
  if (b && b.status !== 'active') {
    const gone = await stripe('GET', 'customers/' + b.stripe_customer_id).then(
      (c) => c?.deleted === true,
      (e) => (/no such customer/i.test(e.message) ? true : Promise.reject(e)));
    if (gone) {
      await sql`delete from public.billing_accounts where student_id = ${studentId} and status <> 'active'`;
      b = undefined;
      fresh = true;
    }
  }
  if (!b) {
    // The family's Stripe record. Stripe emails Direct Debit notices to whoever fills in the form.
    const cus = await stripe('POST', 'customers', {
      email: p.parent_email || p.email,
      name: p.parent_name || p.full_name || undefined,
      description: 'Prime Maths Tutoring: ' + (p.full_name || p.email),
      metadata: { student_id: studentId },
    }, 'customer-' + (LIVE ? 'live-' : '') + studentId + (fresh ? '-' + Date.now() : ''));
    [b] = await sql`insert into public.billing_accounts (student_id, stripe_customer_id, livemode) values (${studentId}, ${cus.id}, ${LIVE})
      on conflict (student_id) do update set updated_at = now() returning *`;
  }
  const cs = await stripe('POST', 'checkout/sessions', {
    mode: 'setup',
    currency: 'gbp',
    customer: b.stripe_customer_id,
    payment_method_types: ['bacs_debit', 'card'],
    success_url: SELF + '?done={CHECKOUT_SESSION_ID}',
    cancel_url: SITE + '/portal?go=payments',
    metadata: { student_id: studentId },
    setup_intent_data: { metadata: { student_id: studentId }, description: 'Lessons with Prime Maths Tutoring for ' + (first(p.full_name) || 'your child') },
  });
  await sql`update public.billing_accounts set pending_checkout_id = ${cs.id},
    status = case when status = 'active' then status else 'pending' end, updated_at = now() where student_id = ${studentId}`;
  return cs.url as string;
}

// When Stripe's page is finished: save how they pay. Safe to run more than once.
async function saveCheckout(id: string): Promise<'saved' | 'open' | 'expired' | 'failed'> {
  const cs = await stripe('GET', 'checkout/sessions/' + encodeURIComponent(id), { expand: ['setup_intent.payment_method'] });
  const studentId = cs.metadata?.student_id;
  const [b] = studentId ? await sql`select * from public.billing_accounts where student_id = ${studentId}` : [];
  if (!b || b.stripe_customer_id !== cs.customer || b.livemode !== LIVE) return 'failed';
  if (cs.status === 'expired') {
    await sql`update public.billing_accounts set pending_checkout_id = null,
      status = case when status = 'pending' then 'none' else status end, updated_at = now()
      where student_id = ${studentId} and pending_checkout_id = ${id}`;
    return 'expired';
  }
  if (cs.status !== 'complete') return 'open';
  const si = cs.setup_intent, pm = si?.payment_method;
  if (!pm || !['succeeded', 'processing'].includes(si.status)) return 'failed';

  let label = '';
  if (pm.type === 'bacs_debit') label = 'Direct Debit, account ending ' + (pm.bacs_debit?.last4 || '');
  else if (pm.type === 'card') {
    const brand = String(pm.card?.brand || 'card').replace(/^./, (c: string) => c.toUpperCase());
    const wallet = pm.card?.wallet?.type === 'apple_pay' ? 'Apple Pay, ' : pm.card?.wallet?.type === 'google_pay' ? 'Google Pay, ' : '';
    label = wallet + brand + ' ending ' + (pm.card?.last4 || '');
  }
  await stripe('POST', 'customers/' + b.stripe_customer_id, { invoice_settings: { default_payment_method: pm.id } });
  const wasActive = b.status === 'active' && b.payment_method_id === pm.id;
  await sql`update public.billing_accounts set status = 'active', method_type = ${pm.type}, method_label = ${label},
    payment_method_id = ${pm.id}, mandate_id = ${si.mandate || null}, set_up_at = now(), updated_at = now(),
    pending_checkout_id = case when pending_checkout_id = ${id} then null else pending_checkout_id end
    where student_id = ${studentId}`;
  if (!wasActive) {
    const [p] = await sql`select full_name from public.profiles where id = ${studentId}`;
    await tellStaff(studentId, (first(p?.full_name) || 'A student') + '\'s payments are set up', label, 'pay-setup:' + pm.id);
  }
  return 'saved';
}

// ---- Charging ----------------------------------------------------------------------------------------
const money = (p: number) => '£' + (p / 100).toFixed(2).replace(/\.00$/, '');
const ukDate = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short' }).format(d);

// Only families who are set up to pay are picked, so lessons waiting on anyone else can't fill the 25 places.
// A lesson claimed over an hour ago with nothing to show for it was cut off half way: it's looked at again.
// Lessons go out an hour after they're confirmed, or an hour after the family sets up payments if that's later.
// With a lesson's id, only that lesson is charged, straight away (an admin pressed "Charge now").
async function chargeDue(only: string | null = null) {
  const rows = await sql`
    update public.lesson_sessions s set charge_claimed_at = now()
    from public.billing_accounts b, public.profiles p
    where b.student_id = s.student_id and b.status = 'active' and b.livemode = ${LIVE} and p.id = s.student_id and p.hourly_rate_pence > 0
      and s.id in (
        select w.id from public.lesson_sessions w
        join public.billing_accounts wb on wb.student_id = w.student_id and wb.status = 'active' and wb.livemode = ${LIVE}
        join public.profiles wp on wp.id = w.student_id and wp.hourly_rate_pence > 0
        where w.status in ('happened', 'late_cancel') and w.charge_status is null
          and (w.charge_claimed_at is null or w.charge_claimed_at < now() - interval '1 hour')
          and (${only}::uuid is null or w.id = ${only}::uuid) and w.starts_at <= now()
          and (${only}::uuid is not null or greatest(w.marked_at, wb.set_up_at, w.created_at) <= now() - interval '1 hour')
        order by w.starts_at limit 25 for update of w skip locked)
    returning s.*, b.stripe_customer_id, b.payment_method_id, b.method_type, b.mandate_id, p.hourly_rate_pence, p.full_name`;
  let charged = 0;
  for (const s of rows) {
    // A late cancellation is charged the fee the tutor chose; a lesson that happened, the full price.
    const amount = s.status === 'late_cancel' && s.cancel_fee_pence != null ? s.cancel_fee_pence : Math.round(s.hourly_rate_pence * s.minutes / 60);
    if (amount <= 0) { await sql`update public.lesson_sessions set charge_claimed_at = null, status = 'cancelled' where id = ${s.id}`; continue; }
    const what = `${s.subject || 'Maths'} lesson, ${ukDate(new Date(s.starts_at))} (${s.minutes} min)${s.status === 'late_cancel' ? ', late cancellation' : ''}`;
    try {
      // If an earlier try got through to Stripe but its answer never got back to us, use that payment: never charge twice.
      const before = await stripe('GET', 'payment_intents', { customer: s.stripe_customer_id, limit: 100 });
      const pi = (before.data || []).find((x: { status: string; metadata?: { session_id?: string } }) =>
        x.metadata?.session_id === s.id && (x.status === 'succeeded' || x.status === 'processing')) || await stripe('POST', 'payment_intents', {
        amount, currency: 'gbp', customer: s.stripe_customer_id, payment_method: s.payment_method_id,
        payment_method_types: [s.method_type], confirm: true,
        ...(s.method_type === 'bacs_debit' ? { mandate: s.mandate_id || undefined } : { off_session: true }),
        description: what + ' for ' + (first(s.full_name) || 'student'),
        metadata: { session_id: s.id, student_id: s.student_id },
      }, 'lesson-' + s.id + '-' + new Date(s.charge_claimed_at).getTime());
      const status = pi.status === 'succeeded' ? 'paid' : pi.status === 'processing' ? 'processing' : 'failed';
      await sql`update public.lesson_sessions set amount_pence = ${amount}, payment_intent_id = ${pi.id}, charge_status = ${status},
        charged_at = now(), charge_error = ${status === 'failed' ? 'Stripe needs the family to confirm this payment.' : null} where id = ${s.id}`;
      if (status === 'failed') await tellStaff(s.student_id, 'Payment needs attention: ' + first(s.full_name), what, 'pay-fail:' + s.id);
      charged++;
    } catch (e) {
      const msg = (e as Error).message;
      await sql`update public.lesson_sessions set amount_pence = ${amount}, charge_status = 'failed', charged_at = now(), charge_error = ${msg} where id = ${s.id}`;
      await tellStaff(s.student_id, 'Payment failed: ' + first(s.full_name) + ', ' + money(amount), what + '. Stripe said: ' + msg, 'pay-fail:' + s.id);
    }
  }
  return charged;
}

// Direct Debits take about three working days to go through: check on them.
async function checkProcessing() {
  const rows = await sql`select s.id, s.student_id, s.payment_intent_id, s.amount_pence, s.starts_at, s.subject, s.minutes, p.full_name
    from public.lesson_sessions s join public.profiles p on p.id = s.student_id
    where s.charge_status = 'processing' and s.payment_intent_id is not null order by s.charged_at limit 50`;
  let changed = 0;
  for (const s of rows) {
    try {
      const pi = await stripe('GET', 'payment_intents/' + s.payment_intent_id);
      if (pi.status === 'succeeded') { await sql`update public.lesson_sessions set charge_status = 'paid', charge_error = null where id = ${s.id}`; changed++; }
      else if (pi.status === 'requires_payment_method' || pi.status === 'canceled') {
        const msg = pi.last_payment_error?.message || 'The Direct Debit didn\'t go through.';
        await sql`update public.lesson_sessions set charge_status = 'failed', charge_error = ${msg} where id = ${s.id}`;
        await tellStaff(s.student_id, 'Payment failed: ' + first(s.full_name) + ', ' + money(s.amount_pence),
          `${s.subject || 'Maths'} lesson, ${ukDate(new Date(s.starts_at))}. ${msg}`, 'pay-fail:' + s.id);
        changed++;
      }
    } catch (e) { console.error('check', s.id, (e as Error).message); }
  }
  return changed;
}

async function runAll() {
  const done = { setups: 0, checked: 0, charged: 0 };
  await dropTestDetails();
  for (const b of await sql`select pending_checkout_id from public.billing_accounts where pending_checkout_id is not null and livemode = ${LIVE} limit 25`) {
    try {
      const r = await saveCheckout(b.pending_checkout_id);
      if (r === 'saved') done.setups++;
      if (r === 'failed') await sql`update public.billing_accounts set pending_checkout_id = null,
        status = case when status = 'pending' then 'none' else status end where pending_checkout_id = ${b.pending_checkout_id}`;
    } catch (e) { console.error('setup', (e as Error).message); }
  }
  done.checked = await checkProcessing();
  done.charged = await chargeDue();
  return done;
}

// ---- Back to our site after Stripe's page (a function can't show a web page itself) --------------------
const thanks = (ok: boolean) => Response.redirect(SITE + '/payment-set-up' + (ok ? '' : '?failed=1'), 303);

// ---- Requests ----------------------------------------------------------------------------------------
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = new URL(req.url);
    if (req.method === 'GET') {
      const id = url.searchParams.get('done') || '';
      if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(id) || !KEY) return thanks(false);
      try { return thanks((await saveCheckout(id)) === 'saved'); } catch (e) { console.error('done', (e as Error).message); return thanks(false); }
    }
    if (req.method !== 'POST') return json({ error: 'Not allowed' }, 405);
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '');

    if (action === 'info') { await dropTestDetails(); return json({ mode: MODE }); }

    if (action === 'run') {
      const given = req.headers.get('x-pmt-secret') || '';
      const [secret] = await sql`select decrypted_secret as value from vault.decrypted_secrets where name = 'pmt_pay_secret'`;
      if (!given || !secret || !sameSecret(given, secret.value)) return json({ error: 'Not allowed' }, 401);
      if (!KEY) return json({ error: 'STRIPE_SECRET_KEY is not set yet.' });
      return json(await runAll());
    }

    const me = await caller(req);
    if (!me) return json({ error: 'Please log in again.' }, 401);
    if (!KEY) return json({ error: 'Payments aren\'t switched on yet. Please check back soon.' }, 503);
    const staff = me.role === 'admin' || me.role === 'tutor';

    if (action === 'setup') {
      const studentId = staff ? String(body.student_id || '') : me.id;
      if (!/^[0-9a-f-]{36}$/.test(studentId)) return json({ error: 'Choose a student.' }, 400);
      return json({ url: await setupLink(studentId), mode: MODE });
    }

    if (me.role !== 'admin') return json({ error: 'Only an admin can do that.' }, 403);
    const sessionId = String(body.session_id || '');
    if (!/^[0-9a-f-]{36}$/.test(sessionId)) return json({ error: 'Bad lesson.' }, 400);

    if (action === 'refund') {
      const [s] = await sql`select id, payment_intent_id, charge_status from public.lesson_sessions where id = ${sessionId}`;
      if (!s || s.charge_status !== 'paid' || !s.payment_intent_id) return json({ error: 'Only a paid lesson can be refunded. A Direct Debit still going through can be refunded once it has cleared.' }, 400);
      await stripe('POST', 'refunds', { payment_intent: s.payment_intent_id, metadata: { session_id: s.id } }, 'refund-' + s.id);
      await sql`update public.lesson_sessions set charge_status = 'refunded' where id = ${s.id}`;
      return json({ ok: true });
    }

    if (action === 'charge') {
      await chargeDue(sessionId);
      const [s] = await sql`select charge_status, charge_error, charge_claimed_at from public.lesson_sessions where id = ${sessionId}`;
      if (!s) return json({ error: 'That lesson wasn\'t found.' }, 400);
      if (!s.charge_status) return json({ error: s.charge_claimed_at ? 'This lesson is being charged right now. Refresh in a minute to see it.'
        : 'This lesson can\'t be charged yet. Check it\'s marked as happened, the family has set up payments, and there\'s a price on the student\'s card.' }, 400);
      return json({ ok: true, status: s.charge_status, error: s.charge_status === 'failed' ? s.charge_error : undefined });
    }

    if (action === 'retry') {
      await sql`update public.lesson_sessions set charge_status = null, charge_claimed_at = null, charge_error = null,
        payment_intent_id = null where id = ${sessionId} and charge_status = 'failed'`;
      return json({ ok: true });
    }

    return json({ error: 'Unknown action' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof StripeError ? 'Stripe said: ' + (e as Error).message : 'Something went wrong.' }, 500);
  }
});
