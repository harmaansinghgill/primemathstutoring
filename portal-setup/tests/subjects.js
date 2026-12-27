// Checks that the student area works for science as well as maths, on the real page with a made-up database.
// Needs Playwright:  node portal-setup/tests/subjects.js [folder for pictures]
const { chromium } = require('playwright'), fs = require('fs'), http = require('http'), path = require('path');
const ROOT = path.join(__dirname, '..', '..'), OUT = process.argv[2];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

// Runs in the page in place of vendor/supabase.js. Everyone here is made up.
function fakeSupabase() {
  const who = new URLSearchParams(location.search).get('as') || 's1', when = '2027-01-04T10:00:00Z';
  const person = (id, name, role, tutor, subjects) => ({ id, email: id + '@example.com', full_name: name, role, tutor_id: tutor || null, also_tutors: [], subjects: subjects || [], created_at: when });
  const file = (id, folder, title) => ({ id, title, kind: 'homework', folder, position: 1, checked: true, file_path: 'x/' + id, file_name: id + '.pdf', created_at: when });
  const hw = (id, subject, title) => ({ id, subject, title, instructions: '', due_date: '2027-01-20', created_by: 't1', created_at: when, attachments: [], questions: [] });
  const T = window.__T = {
    profiles: [person('t1', 'Tara Tutor', 'admin'), person('s1', 'Sam Taylor', 'student', 't1', ['maths', 'physics', 'chemistry']), person('s2', 'Bea Sample', 'student', 't1', ['maths'])],
    library: [file('f1', 'GCSE/GCSE Physics/P1 Energy', 'Energy homework'), file('f2', 'GCSE/GCSE Maths/N1 Physics problems', 'Units homework'), file('f3', 'GCSE/GCSE Combined Science/C1 Atoms', 'Atoms homework')],
    homework: [hw('h1', 'physics', 'Energy stores'), hw('h2', 'maths', 'Surds'), hw('h3', 'chemistry', 'Bonding')],
    homework_students: ['h1', 'h2', 'h3'].map((h) => ({ homework_id: h, student_id: 's1' })),
  };
  T.library.slice().forEach((f) => T.library.push(Object.assign({}, f, { id: f.id + 's', kind: 'slides', title: f.title.replace('homework', 'slides') })));
  window.__log = [];
  function query(t) {
    let op = 'select', row, one = false; const f = [], q = {};
    ['select', 'order', 'limit', 'range', 'gte', 'lte', 'in', 'is', 'neq'].forEach((k) => { q[k] = () => q; });
    q.eq = (k, v) => { f.push((r) => r[k] === v); return q; };
    q.single = q.maybeSingle = () => { one = true; return q; };
    ['insert', 'update', 'upsert', 'delete'].forEach((k) => { q[k] = (r) => { op = k; row = r; window.__log.push([k, t, r]); return q; }; });
    q.then = (a, b) => {
      T[t] = T[t] || [];
      const out = T[t].filter((r) => f.every((g) => g(r)));
      if (op === 'insert') T[t].push(Object.assign({ id: 'n' + window.__log.length, created_at: when }, row));
      if (op === 'update') out.forEach((r) => Object.assign(r, row));
      return Promise.resolve({ data: one ? out[0] : JSON.parse(JSON.stringify(out)), error: null }).then(a, b);
    };
    return q;
  }
  const chan = { on: () => chan, subscribe: () => chan };
  window.supabase = { createClient: () => ({
    from: query, rpc: (n) => Promise.resolve({ data: n === 'staff_names' ? [{ id: 't1', full_name: 'Tara Tutor' }] : null, error: null }),
    auth: { onAuthStateChange() {}, getSession: () => Promise.resolve({ data: { session: {} } }), getUser: () => Promise.resolve({ data: { user: { id: who } } }), signOut() {} },
    functions: { invoke: () => Promise.resolve({ data: {}, error: null }) }, storage: { from: () => ({}) }, channel: () => chan, removeChannel() {},
  }) };
}

let passed = 0, failed = 0;
const ok = (name, good, extra) => { if (good) passed += 1; else { failed += 1; console.log('FAIL', name, extra === undefined ? '' : extra); } };

// What a booking's subject puts on the student's card: the real function, lifted out of the Edge Function
const ts = fs.readFileSync(path.join(__dirname, '..', 'functions', 'student-account', 'index.ts'), 'utf8');
const body = ts.slice(ts.indexOf('function fromSubject')).split('\n}\n')[0] + '\n}';
const fromSubject = new Function(body.replace(/\(subject: string\): \{.*\} \{/, '(subject) {') + '; return fromSubject;')();
[['GCSE Biology', 'biology', 2500, 'GCSE'], ['GCSE Chemistry', 'chemistry', 2500, 'GCSE'], ['GCSE Physics', 'physics', 2500, 'GCSE'], ['GCSE Combined Science', 'science', 2500, 'GCSE'],
  ['A-level Physics', 'physics', 3000, 'A level'], ['GCSE Maths', 'maths', 2500, 'GCSE'], ['A-level Maths', 'maths', 3000, 'A level'], ['GCSE Further Maths', 'maths,further-maths', 2500, 'GCSE'],
  ['A-level Further Maths', 'maths,further-maths', 3500, 'A level'], ['KS3 Maths', 'maths', 2500, 'KS3'], ['Science', 'science', null, '']].forEach(([name, subjects, pence, level]) => {
  const r = fromSubject(name); ok('booking: ' + name, r.subjects.join() === subjects && r.pence === pence && r.level === level, JSON.stringify(r));
});

const server = http.createServer((q, r) => {
  let p = q.url.split('?')[0]; if (p === '/portal') p = '/portal.html';
  if (p === '/vendor/supabase.js') { r.writeHead(200, { 'content-type': 'text/javascript' }); return r.end('(' + fakeSupabase + ')()'); }
  fs.readFile(path.join(ROOT, path.normalize(p)), (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); r.end(b); });
}).listen(0, async () => {
  const browser = await chromium.launch();
  const open = async (who, tab, width = 1100) => {
    const page = await (await browser.newContext({ viewport: { width, height: 900 }, timezoneId: 'Europe/London', locale: 'en-GB' })).newPage();
    page.setDefaultTimeout(6000);
    page.on('pageerror', (e) => ok('no errors on the page', false, e.stack.split('\n').slice(0, 3).join(' ')));
    await page.clock.setFixedTime(new Date('2027-01-15T16:20:00Z'));
    await page.goto(`http://localhost:${server.address().port}/portal?as=${who}`);
    await page.click(`${who === 't1' ? '#staff-tabs' : '#student-tabs'} [data-tab=${tab}]`);
    return page;
  };
  const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const picture = async (p, name) => { if (OUT) await p.screenshot({ path: path.join(OUT, name + '.png'), fullPage: true }); };
  try {
    // A student taking maths and two sciences
    let p = await open('s1', 'homework', 390);
    const text = await p.locator('#student-panels, main').first().innerText();
    ok('homework shows each subject', ['Physics', 'Chemistry', 'Maths'].every((x) => text.includes(x)));
    await p.selectOption('#hw-subject-filter', 'physics');
    ok('homework can be narrowed to physics', await p.getByText('Energy stores').count() === 1 && await p.getByText('Bonding').count() === 0);
    ok('fits a phone', await fits(p)); await picture(p, 'science-student');

    // The tutor's side
    p = await open('t1', 'students');
    const chips = await p.locator('.student-card').first().locator('.chips:not(.also-tutors)').first().textContent();
    ok('every subject is on the card', ['Maths', 'Further Maths', 'Biology', 'Chemistry', 'Physics', 'Combined Science'].every((x) => chips.includes(x)), chips);
    ok('five sciences to add a student with', await p.locator('#add-subject option').filter({ hasText: /Biology|Chemistry|Physics|Science/ }).count() === 5);
    const price = (s) => p.evaluate((v) => { const e = document.getElementById('add-subject'); e.value = v; e.dispatchEvent(new Event('change')); return document.getElementById('add-price').value; }, s);
    ok('prices fill in', await price('GCSE Physics') === '25' && await price('A-level Physics') === '30' && await price('GCSE Maths') === '25');
    await picture(p, 'science-tutor');

    // Sharing a file from the library puts it under the right subject
    const share = async (id, student) => {
      const q = await open('t1', 'resources');
      const folder = await q.evaluate((i) => window.__T.library.find((f) => f.id === i).folder, id), parts = folder.split('/');
      await q.click(`[data-bank-go="${parts[0]}"]`); await q.click(`[data-bank-go="${parts[0]}/${parts[1]}"]`);
      const row = q.locator('.bank-row').first(); await row.locator('[data-bank-panel]').first().click();
      await q.locator(`[data-bank-share="${id}"][data-student="${student}"]`).check();
      return q.evaluate(() => window.__log.filter((x) => x[1] === 'resources').map((x) => x[2].subject).join());
    };
    ok('a physics file goes under Physics', await share('f1', 's1') === 'physics');
    ok('a student without physics still gets it', await share('f1', 's2') === 'all');
    ok('a maths lesson with "Physics" in its name is still maths', await share('f2', 's1') === 'maths');
    ok('combined science, for someone who takes the separate ones', await share('f3', 's1') === 'all');
  } catch (e) { ok('ran to the end', false, e.message.split('\n').slice(0, 4).join(' ')); }
  console.log(`${passed} passed, ${failed} failed`); process.exitCode = failed ? 1 : 0;
  await browser.close(); server.close();
});
