// Checks the Past papers tab on the real page, with a made-up database that lives in memory. Needs Playwright:
//   node portal-setup/tests/past-papers.js [folder for pictures]
const { chromium } = require('playwright'), fs = require('fs'), http = require('http'), path = require('path');
const ROOT = path.join(__dirname, '..', '..'), OUT = process.argv[2];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

// Runs in the page in place of vendor/supabase.js. Everyone here is made up.
function fakeSupabase() {
  const ask = new URLSearchParams(location.search), who = ask.get('as') || 's1', when = '2027-01-04T10:00:00Z';
  const person = (id, name, role, tutor) => ({ id, email: id + '@example.com', full_name: name, role, tutor_id: tutor || null, also_tutors: [], subjects: ['maths'], created_at: when });
  const T = window.__T = {
    profiles: [person('t1', 'Tara Tutor', 'tutor'), person('s1', 'Sam Taylor', 'student', 't1'), person('s2', 'Bea Sample', 'student', 't1')],
    exam_plans: [], paper_scores: [],
    intro_bookings: [{ id: 'b1', tutor_id: 't1', student_id: 's1', status: 'booked', name: 'Sam Taylor', parent_name: 'A Parent', student_name: 'Sam Taylor', email: 'parent@example.com', starts_at: '2027-01-18T17:00:00Z', ends_at: '2027-01-18T17:20:00Z', created_at: when }],
  };
  if (ask.get('data')) {
    T.exam_plans.push({ student_id: 's1', course: 'a-level-edexcel', sitting: '2027-06' }, { student_id: 's2', course: 'gcse-aqa-higher', sitting: '2027-11' });
    [['jun18-1', 61, 100], ['jun18-2', 58, 100], ['jun18-3s', 33, 50], ['jun18-3m', null, 50], ['jun19-1', 70, 100]].forEach((x) => T.paper_scores.push({ student_id: 's1', course: 'a-level-edexcel', paper: x[0], done_on: '2027-01-09', score: x[1], out_of: x[2] }));
    T.paper_scores.push({ student_id: 's2', course: 'gcse-aqa-higher', paper: 'jun17-1', done_on: '2027-01-02', score: 40, out_of: 80 });
  }
  const student = who[0] === 's', missing = ask.get('missing'); window.__fail = false;
  function query(t) {
    let op = 'select', row, keys, one = false; const f = [], q = {};
    ['select', 'order', 'limit', 'range', 'gte', 'lte', 'in', 'is', 'neq'].forEach((k) => { q[k] = () => q; });
    q.eq = (k, v) => { f.push((r) => r[k] === v); return q; };
    q.single = q.maybeSingle = () => { one = true; return q; };
    q.upsert = (r, o) => { op = 'upsert'; row = r; keys = o.onConflict.split(','); return q; };
    q.delete = () => { op = 'delete'; return q; };
    q.insert = q.update = () => q;
    q.then = (a, b) => {
      const ours = /^(exam_plans|paper_scores)$/.test(t);
      if (ours && (missing || (window.__fail && op !== 'select'))) return Promise.resolve({ data: null, error: { message: missing ? 'relation does not exist' : 'Failed to fetch' } }).then(a, b);
      T[t] = T[t] || [];
      let out = T[t].filter((r) => f.every((g) => g(r)));
      if (op === 'select' && ours && student) out = out.filter((r) => r.student_id === who);
      if (op === 'delete') T[t] = T[t].filter((r) => out.indexOf(r) < 0);
      if (op === 'upsert') { const at = T[t].findIndex((r) => keys.every((k) => r[k] === row[k])); if (at < 0) T[t].push(row); else T[t][at] = row; out = [row]; }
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
const server = http.createServer((q, r) => {
  let p = q.url.split('?')[0]; if (p === '/portal') p = '/portal.html';
  if (p === '/vendor/supabase.js') { r.writeHead(200, { 'content-type': 'text/javascript' }); return r.end('(' + fakeSupabase + ')()'); }
  fs.readFile(path.join(ROOT, path.normalize(p)), (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); r.end(b); });
}).listen(0, async () => {
  const browser = await chromium.launch();
  // Only the next few sets are on show; the rest are in a fold
  const unfold = async (p) => { const shut = p.locator('[data-papers-more]:not([open]) > summary'); while (await shut.count()) await shut.first().click(); };
  const open = async (query, tab, width = 1100, at = '2027-01-15T16:20:00Z') => {
    const page = await (await browser.newContext({ viewport: { width, height: 900 }, timezoneId: 'Europe/London', locale: 'en-GB' })).newPage();
    page.on('pageerror', (e) => ok('no errors on the page', false, e.stack.split('\n').slice(0, 3).join(' ')));
    page.setDefaultTimeout(6000);
    page.on('dialog', (d) => d.accept());
    await page.clock.setFixedTime(new Date(at));
    await page.goto(`http://localhost:${server.address().port}/portal?${query}`);
    const nav = query.includes('as=t1') ? '#staff-tabs' : '#student-tabs';
    await page.waitForSelector(nav + ' [data-tab=homework]');
    if (tab) await page.click(`${nav} [data-tab=${tab}]`);
    if (tab === 'papers') await unfold(page);
    return page;
  };
  const picture = async (p, name) => { if (OUT) await p.screenshot({ path: path.join(OUT, name + '.png'), fullPage: true }); };
  const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const cell = (key) => `[data-paper-open="${key}"]`;

  // Before the database part has been run, nothing shows and nothing breaks
  let p = await open('missing=1');
  ok('tab hidden until the database is ready', await p.locator('#tab-papers').isHidden());
  p = await open('missing=1&as=t1', 'students');
  ok('student cards still work without it', await p.locator('.student-card').count() === 2 && await p.locator('.papers-details').count() === 0);

  // A student with nothing yet
  p = await open('', 'papers');
  let box = p.locator('#s-papers');
  ok('asks which exam', /Which exam are you taking/.test(await box.textContent()));
  await picture(p, '1-start');
  await box.locator('button[type=submit]').click();
  ok('needs an exam', /Choose an exam/.test(await box.textContent()));
  const when = () => box.locator('select[name=sitting] option').allTextContents();
  await box.locator('select[name=course]').selectOption('gcse-ocr-higher');
  ok('GCSE has November', (await when()).includes('November 2027'), await when());
  await box.locator('select[name=course]').selectOption('a-level-edexcel');
  ok('A level does not', !(await when()).some((x) => /November/.test(x)) && (await when())[0] === 'Summer 2027', await when());
  await box.locator('button[type=submit]').click();
  await box.locator('.exam-dates').waitFor();
  ok('days to each exam', (await box.locator('.exam-days').allTextContents()).join() === '131 days,145 days,152 days', await box.locator('.exam-days').allTextContents());
  ok('dates', /Wed 26 May, afternoon/.test(await box.textContent()) && /Wed 9 Jun/.test(await box.textContent()));
  ok('nothing done yet', /0 of 40 papers done, 40 left/.test(await box.textContent()));

  // Folding: four sets on show, the rest tucked away
  ok('next four sets on show', await box.locator('.papers-card > .paper-list > li').count() === 4 && !(await box.locator(cell('jun24-1')).isVisible()));
  await unfold(p);

  // Ticking off papers
  await box.locator(cell('jun24-1')).click();
  const form = box.locator('.paper-form'), score = form.locator('[name=score]');
  ok('ready to type the score', await score.evaluate((e) => e === document.activeElement));
  ok('today is filled in', await form.locator('[name=done_on]').inputValue() === '2027-01-15');
  for (const wrong of ['101', '7.5', '-1', 'abc']) { await score.fill(wrong); await form.locator('[type=submit]').click(); ok('no score of ' + wrong, /whole number from 0 to 100/.test(await form.textContent())); }
  await score.fill('72'); await form.locator('[name=done_on]').fill('2027-01-16'); await form.locator('[type=submit]').click();
  ok('no date to come', /hasn't happened yet/.test(await form.textContent()));
  await form.locator('[name=done_on]').fill('2027-01-14');
  await p.evaluate(() => { window.__fail = true; }); await form.locator('[type=submit]').click(); await p.waitForTimeout(50);
  ok('a failed save says so and keeps the score', await score.inputValue() === '72' && (await form.locator('.form-status').textContent()).length > 5 && await form.locator('[type=submit]').isEnabled(), await form.locator('.form-status').textContent());
  await p.evaluate(() => { window.__fail = false; }); await score.press('Enter'); await form.waitFor({ state: 'detached' });
  ok('ticked with its score', /72\/100/.test(await box.locator(cell('jun24-1')).textContent()));
  ok('count and average', /1 of 40 papers done, 39 left · average 72%/.test(await box.textContent()));
  ok('saved properly', JSON.stringify(await p.evaluate(() => __T.paper_scores)) === JSON.stringify([{ student_id: 's1', course: 'a-level-edexcel', paper: 'jun24-1', done_on: '2027-01-14', score: 72, out_of: 100 }]));
  await box.locator(cell('jun24-3s')).click(); await form.locator('[type=submit]').click(); await form.waitFor({ state: 'detached' });
  ok('done without a score', /2 of 40 papers done, 38 left · average 72%/.test(await box.textContent()));
  await box.locator(cell('jun24-3s')).click(); await form.locator('[data-paper-undo]').click(); await form.waitFor({ state: 'detached' });
  ok('unticked', /1 of 40 papers done/.test(await box.textContent()) && await p.evaluate(() => __T.paper_scores.length) === 1);
  await box.locator(cell('jun24-1')).click(); ok('score is there to change', await score.inputValue() === '72'); await box.locator(cell('jun24-1')).click();
  ok('pressing it again closes it', await form.count() === 0);

  // Changing, adding and removing exams
  await box.locator('[data-exam-change]').click(); await box.locator('select[name=sitting]').selectOption('2028-06'); await box.locator('.exam-form [type=submit]').click(); await box.locator('.exam-form').waitFor({ state: 'detached' });
  ok('no dates made up for 2028', /Edexcel hasn't published its summer 2028 dates yet/.test(await box.textContent()) && await box.locator('.exam-dates').count() === 0);
  await box.locator('[data-exam-add]').click();
  ok('the first exam is not offered again', !(await box.locator('select[name=course]').innerHTML()).includes('a-level-edexcel'));
  await box.locator('select[name=course]').selectOption('gcse-aqa-foundation'); await box.locator('select[name=sitting]').selectOption('2027-11'); await box.locator('.exam-form [type=submit]').click(); await box.locator('.exam-dates').waitFor();
  ok('two exams, GCSE first', (await box.locator('.papers-card h3').allTextContents()).join() === 'GCSE Maths Foundation, AQA,A level Maths, Edexcel');
  ok('November dates', /Wed 3 Nov, morning.*Fri 5 Nov, morning.*Tue 9 Nov, morning/.test(await box.textContent()));
  await box.locator('[data-exam-change="a-level-edexcel"]').click(); await box.locator('[data-exam-remove]').click(); await p.waitForTimeout(50);
  ok('exam taken off, scores kept', await box.locator('.papers-card').count() === 1 && await p.evaluate(() => __T.paper_scores.length) === 1);
  await p.click('#student-tabs [data-tab=homework]'); await p.click('#student-tabs [data-tab=papers]');
  ok('still there after changing tab', await box.locator('.papers-card').count() === 1);

  // Other days
  p = await open('data=1', 'papers', 1100, '2027-06-09T06:00:00Z');
  ok('on the day of paper 2', (await p.locator('.exam-days').allTextContents()).join() === 'Done,Today,7 days', await p.locator('.exam-days').allTextContents());
  p = await open('data=1', 'papers', 1100, '2027-09-01T06:00:00Z');
  ok('after they have all finished', (await p.locator('.exam-days').allTextContents()).join() === 'Done,Done,Done');

  // Pictures and narrow screens
  p = await open('data=1', 'papers'); await p.click(cell('jun19-2')); await picture(p, '2-student');
  ok('average leaves out papers with no score', /5 of 40 papers done, 35 left · average 63%/.test(await p.textContent('#s-papers')), await p.textContent('.papers-sum'));
  ok('fits', await fits(p));
  for (const width of [360, 390, 768]) { p = await open('data=1', 'papers', width); await p.click(cell('jun19-2')); ok('fits at ' + width, await fits(p)); if (width === 390) await picture(p, '3-phone'); }

  // Tutors
  p = await open('as=t1&data=1', 'students');
  const card = p.locator('.student-card', { hasText: 'Sam Taylor' }), papers = card.locator('.papers-details');
  await card.locator('summary').first().click();
  ok('summary on the card', /5 of 40 done, next exam in 131 days/.test(await papers.textContent()), await papers.textContent());
  await papers.locator('summary').first().click(); await papers.locator('.papers-card > .paper-list').first().waitFor(); await unfold(p);
  ok("tutor sees the student's scores", /61\/100/.test(await papers.textContent()));
  await papers.locator(cell('jun22-1')).click(); await papers.locator('[name=score]').fill('80'); await papers.locator('.paper-form [type=submit]').click(); await papers.locator('.paper-form').waitFor({ state: 'detached' });
  ok('tutor adds a score for them', await p.evaluate(() => __T.paper_scores.some((x) => x.student_id === 's1' && x.paper === 'jun22-1' && x.score === 80)));
  ok('card line keeps up', /6 of 40 done/.test(await papers.locator('summary').first().textContent()));
  await picture(p, '4-tutor');
  await card.locator('.student-form .fold > summary').first().click(); await p.fill('#name-s1', 'Sam T'); await card.locator('.student-form [type=submit]').click(); await p.waitForTimeout(150);
  ok('saving the card still works', await p.locator('.papers-details[open] .paper-list').count() >= 1);
  await p.setViewportSize({ width: 390, height: 900 }); ok('tutor view fits a phone', await fits(p));
  await p.setViewportSize({ width: 1100, height: 900 }); await p.click('#staff-tabs [data-tab=intros]'); await p.waitForTimeout(100);
  const preview = p.locator('[data-acct-preview]').first();
  if (await preview.count()) {
    await preview.click(); await p.click('[data-ptab=papers]');
    ok('preview shows the tab', await p.locator('.preview-body .papers-card').count() === 1, await p.textContent('.preview-body')); await picture(p, '5-preview');
  } else ok('preview button found', false);

  console.log(`${passed} passed, ${failed} failed`); process.exitCode = failed ? 1 : 0;
  await browser.close(); server.close();
});
