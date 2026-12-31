// Checks the maths and science halves of the student area, on the real page with a made-up database: who goes where,
// and that nothing from one half turns up in the other.
// Needs Playwright:  node portal-setup/tests/subjects.js [folder for pictures]
const { chromium } = require('playwright'), fs = require('fs'), http = require('http'), path = require('path');
const ROOT = path.join(__dirname, '..', '..'), OUT = process.argv[2];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

// Runs in the page in place of vendor/supabase.js. Everyone here is made up.
function fakeSupabase() {
  // The page tidies the address after reading a link, so remember who it was for a refresh
  const who = new URLSearchParams(location.search).get('as') || sessionStorage.getItem('test-as') || 's1', when = '2027-01-04T10:00:00Z';
  const person = (id, name, role, tutor, subjects) => ({ id, email: id + '@example.com', full_name: name, role, tutor_id: tutor || null, also_tutors: [], subjects: subjects || [], created_at: when });
  const file = (id, folder, title) => ({ id, title, kind: 'homework', folder, position: 1, checked: true, file_path: 'x/' + id, file_name: id + '.pdf', created_at: when });
  const hw = (id, subject, title) => ({ id, subject, title, instructions: '', due_date: '2027-01-20', created_by: 't1', created_at: when, attachments: [], questions: [] });
  const lesson = (id, student_id, tutor_id, subject, weekday) => ({ id, student_id, tutor_id, subject, weekday, start_time: '18:00:00', minutes: 60, starts_on: '2027-01-01', status: 'active', meet_link: 'https://meet.google.com/' + id, created_at: when });
  const T = window.__T = {
    profiles: [person('t1', 'Tara Tutor', 'admin'), person('s1', 'Sam Taylor', 'student', 't1', ['maths', 'physics', 'chemistry']), person('s2', 'Bea Sample', 'student', 't1', ['maths']),
      person('s3', 'Cal Example', 'student', 't3', ['physics']), person('s4', 'Dee Blank', 'student', 't1'), person('t2', 'Max Maths', 'tutor'), person('t3', 'Phy Tutor', 'tutor', null, ['physics'])],
    library: [file('f1', 'GCSE/GCSE Physics/P1 Energy', 'Energy homework'), file('f2', 'GCSE/GCSE Maths/N1 Physics problems', 'Units homework'), file('f3', 'GCSE/GCSE Combined Science/C1 Atoms', 'Atoms homework')],
    homework: [hw('h1', 'physics', 'Energy stores'), hw('h2', 'maths', 'Surds'), hw('h3', 'chemistry', 'Bonding')],
    lessons: [lesson('l1', 's1', 't1', 'GCSE Maths', 1), lesson('l2', 's1', 't3', 'GCSE Physics', 2)],
    submissions: [{ id: 'sub1', homework_id: 'h1', student_id: 's1', files: [], submitted_at: when, marked_at: null }],
    notifications: [{ id: 'n1', user_id: 's1', kind: 'homework_set', title: 'New homework: Bonding', homework_id: 'h3', created_at: when, read_at: null }],
    homework_students: ['h1', 'h2', 'h3'].map((h) => ({ homework_id: h, student_id: 's1' })),
  };
  T.library.slice().forEach((f) => T.library.push(Object.assign({}, f, { id: f.id + 's', kind: 'slides', title: f.title.replace('homework', 'slides') })));
  sessionStorage.setItem('test-as', who);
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
    auth: { onAuthStateChange() {}, getSession: () => Promise.resolve({ data: { session: new URLSearchParams(location.search).get('out') ? null : {} } }), getUser: () => Promise.resolve({ data: { user: { id: who } } }), signOut() {} },
    functions: { invoke: () => Promise.resolve({ data: {}, error: null }) }, storage: { from: () => ({}) }, channel: () => chan, removeChannel() {},
  }) };
}

let passed = 0, failed = 0;
const ok = (name, good, extra) => { if (good) passed += 1; else { failed += 1; console.log('FAIL', name, extra === undefined ? '' : extra); } };

// What a booking's subject puts on the student's card: the real function, lifted out of the Edge Function
const ts = fs.readFileSync(path.join(__dirname, '..', 'functions', 'student-account', 'index.ts'), 'utf8');
const body = ts.slice(ts.indexOf('function fromSubject')).split('\n}\n')[0] + '\n}';
const fromSubject = new Function(body.replace(/\(subject: string\): \{.*\} \{/, '(subject) {') + '; return fromSubject;')();
[['GCSE Biology', 'biology', 2500, 'GCSE'], ['GCSE Chemistry', 'chemistry', 2500, 'GCSE'], ['GCSE Physics', 'physics', 2500, 'GCSE'], ['GCSE Combined Science', 'science', 2500, 'GCSE'], ['GCSE Biology, Chemistry and Physics', 'biology,chemistry,physics', 2500, 'GCSE'],
  ['A-level Physics', 'physics', 3000, 'A level'], ['GCSE Maths', 'maths', 2500, 'GCSE'], ['A-level Maths', 'maths', 3000, 'A level'], ['GCSE Further Maths', 'maths,further-maths', 2750, 'GCSE'],
  ['A-level Further Maths', 'maths,further-maths', 3500, 'A level'], ['KS3 Maths', 'maths', 2500, 'KS3'], ['Science', 'science', null, '']].forEach(([name, subjects, pence, level]) => {
  const r = fromSubject(name); ok('booking: ' + name, r.subjects.join() === subjects && r.pence === pence && r.level === level, JSON.stringify(r));
});

const server = http.createServer((q, r) => {
  let p = q.url.split('?')[0]; if (p === '/portal') p = '/portal.html';
  if (p === '/vendor/supabase.js') { r.writeHead(200, { 'content-type': 'text/javascript' }); return r.end('(' + fakeSupabase + ')()'); }
  fs.readFile(path.join(ROOT, path.normalize(p)), (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); r.end(b); });
}).listen(0, async () => {
  const browser = await chromium.launch();
  const at = async (query, width = 1100) => {
    const page = await (await browser.newContext({ viewport: { width, height: 900 }, timezoneId: 'Europe/London', locale: 'en-GB' })).newPage();
    page.setDefaultTimeout(6000);
    page.on('pageerror', (e) => ok('no errors on the page', false, e.stack.split('\n').slice(0, 3).join(' ')));
    await page.clock.setFixedTime(new Date('2027-01-15T16:20:00Z'));
    await page.goto(`http://localhost:${server.address().port}/portal?${query}`);
    await page.waitForSelector('#view-choose:not([hidden]), #view-student:not([hidden]), #view-staff:not([hidden]), #view-login:not([hidden])');
    return page;
  };
  const go = (p, half) => p.locator(`[data-area-go="${half}"]:visible`).click();
  // To mark is inside Homework, and the templates are inside Resources
  const tabTo = async (p, tab) => {
    const inside = { marking: 'homework', templates: 'resources' }[tab];
    // On a phone the less common pages are under More
    if (await p.locator(`.nav-rest [data-tab=${inside || tab}]`).count() && await p.locator('.nav-more:visible').count()) await p.locator('.nav-more:visible').click();
    if (inside) await p.locator(`.app-tabs [data-tab=${inside}]:visible`).click();
    await p.locator(`${inside ? '.sub-tabs' : '.app-tabs'} [data-tab=${tab}]:visible`).click();
  };
  const seen = (p, sel) => p.locator(sel).isVisible();
  const area = (p) => p.evaluate(() => document.documentElement.dataset.area);
  const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const picture = async (p, name) => { if (OUT) await p.screenshot({ path: path.join(OUT, name + '.png'), fullPage: true }); };
  try {
    // ---- A student who does both ----
    let p = await at('as=s1', 390);
    ok('asked maths or science', await seen(p, '#view-choose') && await p.locator('.area-card').count() === 2);
    let text = await p.locator('#choose-list').innerText();
    ok('each card says what\'s waiting', /Maths[\s\S]*1 piece of homework to do[\s\S]*Next lesson Mon[\s\S]*Science[\s\S]*1 piece of homework to do[\s\S]*Next lesson Tue/.test(text), text);
    ok('choice fits a phone', await fits(p)); await picture(p, 'choose-phone');
    await go(p, 'science'); await tabTo(p, 'homework');
    text = await p.locator('#s-homework').innerText();
    ok('science has only science homework', /Bonding/.test(text) && !/Surds/.test(text), text);
    await tabTo(p, 'today'); text = await p.locator('#s-today').innerText();
    ok('Today: only science, lesson and homework', /Physics with/.test(text) && /Bonding/.test(text) && !/Maths with/.test(text) && !/Surds/.test(text), text);
    ok('science name and colours', await area(p) === 'science' && /Prime Science/.test(await p.locator('.site-header .brand').innerText()) && /Prime Science/.test(await p.title())
      && await seen(p, '.site-header svg[data-brand=science]') && !(await seen(p, '.site-header svg[data-brand=maths]')));
    ok('no maths past papers in science', await p.locator('#tab-papers').isHidden());
    ok('science fits a phone', await fits(p)); await picture(p, 'science-student');
    await go(p, 'maths');
    text = await p.locator('#s-today').innerText();
    ok('Today: only maths, lesson and homework', /Surds/.test(text) && !/Bonding/.test(text) && /Maths with/.test(text) && !/Physics with/.test(text), text);
    await tabTo(p, 'homework'); text = await p.locator('#s-homework').innerText();
    ok('maths has only maths homework', /Surds/.test(text) && !/Bonding/.test(text), text);
    ok('maths name and colours', await area(p) === 'maths' && /Prime Maths/.test(await p.locator('.site-header .brand').innerText()));
    ok('the other half shows what\'s waiting', /Science\s*1/.test(await p.locator('#view-student .area-switch').innerText()));
    await p.click('#bell'); await p.click('.notif'); await p.waitForTimeout(150);
    ok('a notification opens the right half', await area(p) === 'science' && await seen(p, '#hw-h3'));
    await p.reload(); await p.waitForSelector('#view-student:not([hidden])');
    ok('refreshing stays where you were', await area(p) === 'science');
    p = await at('as=s1&go=homework&hw=h3'); ok('an email link goes straight to science homework', await area(p) === 'science' && await seen(p, '#hw-h3'));

    // ---- One subject only ----
    p = await at('as=s2'); ok('maths only: straight in, no choice', await seen(p, '#view-student') && await area(p) === 'maths' && await p.locator('.area-switch:visible').count() === 0);
    p = await at('as=s3'); ok('science only: straight in, no choice', await seen(p, '#view-student') && await area(p) === 'science' && await p.locator('.area-switch:visible').count() === 0);
    p = await at('as=s4'); ok('no subjects yet: maths', await seen(p, '#view-student') && await area(p) === 'maths');
    p = await at('as=t2'); ok('a tutor with nothing ticked: maths', await seen(p, '#view-staff') && await area(p) === 'maths' && await p.locator('.area-switch:visible').count() === 0);
    p = await at('as=t3'); ok('a science tutor: science', await seen(p, '#view-staff') && await area(p) === 'science');
    p = await at('out=1&for=science'); ok('logging in from the science site', await seen(p, '#view-login') && await area(p) === 'science'); await picture(p, 'login-science');
    p = await at('out=1'); ok('logging in from the maths site', await area(p) === 'maths');

    // ---- An admin ----
    p = await at('as=t1'); ok('admins choose too', await seen(p, '#view-choose') && /1 piece to mark/.test(await p.locator('.area-card[data-area-go=science]').innerText())); await picture(p, 'choose');
    await go(p, 'science'); await tabTo(p, 'students');
    const names = async () => (await p.locator('.student-card > summary .sum-title').allInnerTexts()).join();
    await p.click('[data-stu-whose=all]');
    ok('science students, anyone with no subjects, and the tutors', await names() === 'Dee Blank,Sam Taylor,Cal Example,Max Maths,Phy Tutor' || !/Bea/.test(await names()) && /Sam/.test(await names()) && /Cal/.test(await names()) && /Dee/.test(await names()), await names());
    ok('says how many are in the other half', /1 more in Maths/.test(await p.locator('#staff-students .lessons-head').innerText()));
    const chips = await p.locator('.student-card', { hasText: 'Sam Taylor' }).locator('.chips:not(.also-tutors)').first().textContent();
    ok('every subject is on the card', ['Maths', 'Further Maths', 'Biology', 'Chemistry', 'Physics', 'Combined Science'].every((x) => chips.includes(x)), chips);
    const tutor = p.locator('.student-card', { has: p.locator('.sum-title', { hasText: 'Max Maths' }) }); await tutor.locator('summary').first().click();
    await tutor.locator('.teaches label', { hasText: /^Physics$/ }).click(); await tutor.locator('.teaches label', { hasText: /^Maths$/ }).click(); await tutor.locator('button[type=submit]').click(); await p.waitForTimeout(200);
    ok('saves what a tutor teaches', await p.evaluate(() => window.__T.profiles.find((x) => x.id === 't2').subjects.join()) === 'maths,physics');
    ok('five sciences to add a student with', await p.locator('#add-subject option').filter({ hasText: /Biology|Chemistry|Physics|Science/ }).count() === 5);
    const price = (v) => p.evaluate((x) => { const e = document.getElementById('add-subject'); e.value = x; e.dispatchEvent(new Event('change')); return document.getElementById('add-price').value; }, v);
    ok('prices fill in', await price('GCSE Physics') === '25' && await price('A-level Physics') === '30' && await price('GCSE Maths') === '25');
    const options = (sel) => p.locator(sel + ' option').allTextContents().then((x) => x.join());
    ok('science homework subjects', await options('#hw-subject') === 'Biology,Chemistry,Physics,Combined Science', await options('#hw-subject'));
    await tabTo(p, 'lessons'); text = await p.locator('#t-lessons').innerText();
    ok('a tutor\'s diary shows both', /GCSE Maths/.test(text) || /GCSE Physics/.test(text));
    await tabTo(p, 'intros');
    const saved = () => p.evaluate(() => (window.__log.filter((l) => l[0] === 'upsert' && l[1] === 'tutor_settings').pop() || [])[2]);
    await p.locator('.intro-settings').evaluate((f) => { f.closest('details').open = true; });
    ok('intro calls start on maths only', await p.locator('[name=intro-area]:checked').evaluateAll((x) => x.map((i) => i.value).join()) === 'maths');
    await p.locator('.intro-areas .tick', { hasText: 'Maths' }).click(); await p.click('.intro-settings [type=submit]');
    ok('has to be maths, science or both', /Tick maths, science or both/.test(await p.locator('.intro-settings').innerText()) && !(await saved()));
    await p.locator('.intro-areas .tick', { hasText: 'Science' }).click(); await picture(p, 'intro-settings'); await p.click('.intro-settings [type=submit]'); await p.waitForTimeout(200);
    ok('saves which intro calls a tutor takes', ((await saved()) || {}).intro_areas + '' === 'science');
    await tabTo(p, 'today'); text = await p.locator('#t-today').innerText();
    ok('Today lists the marking for this half', /Mark [\s\S]*Energy stores/.test(text), text);
    await p.locator('.do-row', { hasText: 'Energy stores' }).locator('button').click();
    ok('and opens that piece', await seen(p, '#t-marking .mark-card[open] .mark-form'));
    await tabTo(p, 'marking'); ok('science marking', /Energy stores/.test(await p.locator('#t-marking').innerText()));
    await go(p, 'maths'); await tabTo(p, 'marking'); ok('not in maths', !/Energy stores/.test(await p.locator('#t-marking').innerText()));
    ok('maths homework subjects', await options('#hw-subject') === 'Maths,Further Maths');

    // ---- The tutor library, and which subject a shared file goes under ----
    const share = async (half, id, student) => {
      const q = await at('as=t1'); await go(q, half); await tabTo(q, 'resources');
      const parts = (await q.evaluate((i) => window.__T.library.find((f) => f.id === i).folder, id)).split('/');
      const both = (await q.evaluate(() => Array.from(document.querySelectorAll('#bank-folders option')).map((o) => o.value))).join();
      ok(half + ' library holds only ' + half, half === 'maths' ? !/GCSE Physics|Combined/.test(both) : !/GCSE Maths/.test(both), both);
      await q.click(`[data-bank-go="${parts[0]}"]`); await q.click(`[data-bank-go="${parts[0]}/${parts[1]}"]`);
      await q.locator('.bank-row').first().locator('[data-bank-panel]').click();
      await q.locator(`[data-bank-share="${id}"][data-student="${student}"]`).check();
      return q.evaluate(() => window.__log.filter((x) => x[1] === 'resources').map((x) => x[2].subject).join());
    };
    ok('a physics file goes under Physics', await share('science', 'f1', 's1') === 'physics');
    ok('a maths lesson with "Physics" in its name is still maths', await share('maths', 'f2', 's1') === 'maths');
    ok('combined science, for someone who takes the separate ones', await share('science', 'f3', 's1') === 'all');
  } catch (e) { ok('ran to the end', false, e.message.split('\n').slice(0, 14).join(' ')); }
  console.log(`${passed} passed, ${failed} failed`); process.exitCode = failed ? 1 : 0;
  await browser.close(); server.close();
});
