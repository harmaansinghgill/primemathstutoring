// The student area for Prime Maths Tutoring and Prime Science Tutoring: one login, with maths and science kept apart.
// Homework, hand-ins, self-marking, marking, messages, notifications and resources, all stored in Supabase.
// Setup steps are in portal-setup/README.md.
(function () {
  // From Supabase: Project Settings, then API Keys. Both are safe to publish:
  // the security rules in portal-setup/*.sql decide what each person can see.
  var SUPABASE_URL = 'https://ebakrrsdpwuhcdouiyep.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_Cphe2mLKw0igMh6O4Iqang_aR4lArXg';

  // The two halves of the student area. site: where its logo and "Back to the site" go.
  var AREAS = {
    maths: { name: 'Maths', brand: 'Prime Maths Tutoring', about: 'Maths and Further Maths', site: '/' },
    science: { name: 'Science', brand: 'Prime Science Tutoring', about: 'Biology, Chemistry and Physics', site: 'https://www.primesciencetutoring.co.uk/' },
  };
  var SUBJECTS = [
    { id: 'maths', name: 'Maths', area: 'maths' },
    { id: 'further-maths', name: 'Further Maths', area: 'maths' },
    { id: 'biology', name: 'Biology', area: 'science' },
    { id: 'chemistry', name: 'Chemistry', area: 'science' },
    { id: 'physics', name: 'Physics', area: 'science' },
    { id: 'science', name: 'Combined Science', area: 'science' },
  ];
  // Words like 'GCSE Physics', from a lesson or a booking. Anything that isn't a science is maths.
  function areaOfText(text) { return /biology|chemistry|physics|science/i.test(text || '') ? 'science' : 'maths'; }
  function brandOf(text) { return AREAS[areaOfText(text)].brand; }
  var BUCKET = 'portal';

  // --- Small helpers ------------------------------------------------------------------------------
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function by(list, key, value) { return list.filter(function (x) { return x[key] === value; }); }
  function subjectName(id) {
    if (id === 'all') return 'All subjects';
    var s = SUBJECTS.filter(function (x) { return x.id === id; })[0];
    return s ? s.name : id;
  }
  function firstName(name) { return (name || '').trim().split(/\s+/)[0] || 'there'; }
  function localDay(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function formatDate(iso, withYear) {
    if (!iso) return '';
    var d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso);
    return d.toLocaleDateString('en-GB', withYear ? { day: 'numeric', month: 'short', year: 'numeric' } : { weekday: 'short', day: 'numeric', month: 'short' });
  }
  // "14:05" today, "Yesterday 09:12", otherwise "Sat 15 Nov, 10:30"
  function formatWhen(iso) {
    var d = new Date(iso), now = new Date();
    var time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    if (localDay(d) === localDay(now)) return time;
    var y = new Date(now); y.setDate(y.getDate() - 1);
    if (localDay(d) === localDay(y)) return 'Yesterday ' + time;
    return formatDate(iso) + ', ' + time;
  }
  function daysUntil(isoDate) {
    var today = new Date(); today.setHours(12, 0, 0, 0);
    return Math.round((new Date(isoDate + 'T12:00:00') - today) / 86400000);
  }
  function handedInLate(h, s) { return !!(h.due_date && s && localDay(new Date(s.submitted_at)) > h.due_date); }
  function safeFileName(name) {
    var clean = name.normalize('NFKD').replace(/[^\w.\-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    return Date.now() + '-' + Math.random().toString(36).slice(2, 6) + '-' + (clean || 'file');
  }
  function say(form, message, kind) {
    var el = form.querySelector('.form-status');
    if (!el) return;
    el.textContent = message || '';
    el.className = 'form-status' + (kind ? ' is-' + kind : '');
  }
  function busy(form, on) {
    var b = form.querySelector('button[type="submit"]');
    if (b) b.disabled = on;
  }
  // Adds up marks written like "4/5" and "9/10". Anything else is left as written.
  function totalMark(a, b) {
    var re = /^\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*$/;
    var x = re.exec(a || ''), y = re.exec(b || '');
    if (!x || !y) return '';
    var add = function (p, q) { return Math.round((parseFloat(p) + parseFloat(q)) * 100) / 100; };
    return add(x[1], y[1]) + '/' + add(x[2], y[2]);
  }
  function multiline(text) { return esc(text).replace(/\n/g, '<br>'); }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
  function friendly(error) {
    var m = (error && error.message) || '';
    if (/Invalid login credentials/i.test(m)) return 'That email and password don\'t match. Check them and try again.';
    if (/Email not confirmed/i.test(m)) return 'Your account isn\'t ready yet. Ask your tutor to confirm it.';
    if (/rate limit/i.test(m)) return 'Too many attempts. Wait a few minutes and try again.';
    if (/Failed to fetch|NetworkError/i.test(m)) return 'Couldn\'t reach the server. Check your internet connection and try again.';
    if (/Payload too large|exceeded the maximum/i.test(m)) return 'That file is too big. Files can be up to 50 MB.';
    if (/already been marked/i.test(m)) return 'Your tutor has already marked this, so it can\'t be changed. Send them a message instead.';
    return m || 'Something went wrong. Please try again.';
  }
  function check(res) { if (res.error) throw res.error; return res.data; }

  // Views: only one is shown at a time.
  var VIEWS = ['loading', 'setup', 'login', 'forgot', 'password', 'choose', 'student', 'staff'];
  function show(view) {
    VIEWS.forEach(function (v) { $('view-' + v).hidden = v !== view; });
    window.scrollTo(0, 0);
  }

  // --- Start up -----------------------------------------------------------------------------------
  var configured = SUPABASE_URL.indexOf('PASTE') !== 0 && SUPABASE_KEY.indexOf('PASTE') !== 0 && window.supabase;
  if (!configured) { show('setup'); return; }

  // A link from an invite or password reset email lands here with this in the address.
  var arrivedFor = new URLSearchParams(location.hash.slice(1)).get('type');
  // The science website's "Log in" links here with ?for=science, so the page you log in on matches the site you came from.
  var area = new URLSearchParams(location.search).get('for') === 'science' ? 'science' : 'maths';
  dress(area);
  // A link from a notification email, e.g. /portal?go=homework&hw=...
  var deepLink = (function () {
    var q = new URLSearchParams(location.search);
    if (!q.get('go')) return null;
    history.replaceState(null, '', location.pathname);
    return { tab: q.get('go'), hw: q.get('hw'), student: q.get('s'), google: q.get('google') };
  })();
  var client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  var me = null;          // the logged-in person's profile
  var staff = false;      // tutors and admins
  var D = null;           // everything loaded for this person, for the half they're in (maths or science)
  var ALL = null;         // the parts of it that belong to one half or the other, from both
  var tab = 'today';
  var passwordReturn = null;
  var live = null, poll = null;

  client.auth.onAuthStateChange(function (event) {
    if (event === 'PASSWORD_RECOVERY') { passwordReturn = null; show('password'); }
    if (event === 'SIGNED_OUT') {
      var wasIn = !!me;
      stopLive(); me = null; D = null; ALL = null; bank = null; remember(null); setAccount(null); show('login');
      // Start the page afresh, so nothing of theirs is left on it for the next person on this computer
      if (wasIn) location.replace(location.pathname);
    }
  });

  client.auth.getSession().then(function (res) {
    var session = res.data && res.data.session;
    if (!session) return show('login');
    if (arrivedFor === 'recovery' || arrivedFor === 'invite') {
      history.replaceState(null, '', location.pathname);
      return loadProfile().then(function () { passwordReturn = null; show('password'); });
    }
    return enter();
  });

  function setAccount(profile) {
    $('account').hidden = !profile;
    $('back-link').hidden = !!profile;
    if (!profile) closeNotifications();
  }

  function loadProfile() {
    return client.auth.getUser().then(function (res) {
      var user = res.data && res.data.user;
      if (!user) throw new Error('Not logged in');
      return client.from('profiles').select('*').eq('id', user.id).single();
    }).then(function (res) {
      me = check(res);
      staff = me.role === 'tutor' || me.role === 'admin';
      setAccount(me);
      return me;
    });
  }

  function enter() {
    show('loading');
    return loadProfile().then(function () {
      if (staff) setUpStaffForms();
      return load();
    }).then(function () {
      startLive();
      var mine = myAreas(), link = deepLink, last = remembered();
      deepLink = null;
      if (mine.length > 1 && !link && mine.indexOf(last) < 0) return choose();
      go(mine.indexOf(last) >= 0 ? last : mine[0], link);
    }).catch(function (e) {
      show('login');
      say($('login-form'), friendly(e), 'error');
    });
  }

  // --- Maths or science ---------------------------------------------------------------------------
  // Homework, resources, past papers, a student's lessons and the tutor library are split into two halves. Messages, payments,
  // notifications and a tutor's own diary are shared. This is about keeping things tidy: what each person is
  // allowed to see is decided by the rules in portal-setup/*.sql.
  function dress(a) {
    document.documentElement.dataset.area = a;
    document.title = 'Student Area | ' + AREAS[a].brand;
    document.querySelectorAll('[data-brand]').forEach(function (el) { el.toggleAttribute('hidden', el.dataset.brand !== a); });
    document.querySelectorAll('[data-site]').forEach(function (el) { el.href = AREAS[a].site + el.dataset.site; });
    document.querySelector('.site-header .brand').setAttribute('aria-label', AREAS[a].brand + ', home page');
  }
  // Kept until the tab is closed, so refreshing the page doesn't ask again
  function remember(a) { try { if (a) sessionStorage.setItem('pmt-area', a); else sessionStorage.removeItem('pmt-area'); } catch (e) { /* private browsing */ } }
  function remembered() { try { return sessionStorage.getItem('pmt-area'); } catch (e) { return null; } }
  function areaOfSubject(id) { var s = by(SUBJECTS, 'id', id)[0]; return s ? s.area : 'maths'; }
  function areaOfFolder(folder) { return areaOfText((folder || '').split('/').slice(0, 2).join(' ')); }
  function inArea(subject, a) { return subject === 'all' || areaOfSubject(subject) === (a || area); }
  // A student with no subjects ticked yet shows in both halves, so nobody goes missing
  function takesArea(p) { return !(p.subjects || []).length || p.subjects.some(function (s) { return areaOfSubject(s) === area; }); }
  function areaSubjects() { return by(SUBJECTS, 'area', area); }

  // Which halves someone has. Admins have both. Everyone else goes by the subjects on their card, plus any lessons they have.
  function myAreas() {
    var ids = Object.keys(AREAS);
    if (me.role === 'admin') return ids;
    var has = {};
    (me.subjects || []).forEach(function (s) { has[areaOfSubject(s)] = true; });
    ALL.lessons.forEach(function (l) { if (l.status === 'active' && (staff ? l.tutor_id === me.id : l.student_id === me.id)) has[areaOfText(l.subject)] = true; });
    var mine = ids.filter(function (a) { return has[a]; });
    return mine.length ? mine : ['maths'];
  }
  function split() {
    D.homework = ALL.homework.filter(function (h) { return inArea(h.subject); });
    D.resources = ALL.resources.filter(function (r) { return inArea(r.subject); });
    D.lessons = staff ? ALL.lessons : ALL.lessons.filter(function (l) { return areaOfText(l.subject) === area; });
    $('tab-papers').hidden = !Papers.ready();
  }
  // Things to do in one half: homework for a student, marking for a tutor
  function waitingIn(a) {
    var hw = ALL.homework.filter(function (h) { return inArea(h.subject, a); });
    if (!staff) return hw.filter(function (h) { return !submissionFor(h.id, me.id); }).length;
    var ids = hw.map(function (h) { return h.id; });
    return D.submissions.filter(function (s) { return !s.marked_at && ids.indexOf(s.homework_id) >= 0; }).length;
  }
  function choose() {
    $('choose-greeting').textContent = 'Hi, ' + firstName(me.full_name);
    $('choose-list').innerHTML = myAreas().map(function (a) {
      var n = waitingIn(a), next = Lessons.coming(ALL.lessons.filter(function (l) { return areaOfText(l.subject) === a && (!staff || l.tutor_id === me.id); }), 14)
        .filter(function (r) { return !r.cancel; })[0];
      return '<button type="button" class="area-card" data-area-go="' + a + '"><span class="area-art" aria-hidden="true">' + document.querySelector('.site-header svg[data-brand="' + a + '"]').outerHTML.replace(' hidden=""', '') + '</span>' +
        '<span class="area-text"><strong>' + AREAS[a].name + '</strong><span>' + AREAS[a].about + '</span></span>' +
        '<span class="area-facts"><span>' + (n ? plural(n, 'piece') + (staff ? ' to mark' : ' of homework to do') : staff ? 'Nothing to mark' : 'No homework to do') + '</span>' +
        (next ? '<span>Next lesson ' + esc((next.live ? 'now' : Lessons.dayLabel(next.key) + ', ' + Lessons.clock(next.start))) + '</span>' : '') + '</span></button>';
    }).join('');
    show('choose');
  }
  function go(a, link) {
    if (link && link.hw) { var h = by(ALL.homework, 'id', link.hw)[0]; if (h && h.subject !== 'all') a = areaOfSubject(h.subject); }
    area = a; remember(a); dress(a); split(); drawSwitch();
    HwFilter.subject = 'all';
    if (tab === 'papers' && !Papers.ready()) tab = 'today';
    if (staff) setUpStaffForms();
    show(staff ? 'staff' : 'student');
    if (link) goTo(link); else openTab(tab);
  }
  function drawSwitch() {
    var mine = myAreas();
    document.querySelectorAll('.area-switch').forEach(function (el) {
      el.hidden = mine.length < 2;
      el.innerHTML = mine.map(function (a) {
        var n = a === area ? 0 : waitingIn(a);
        return '<button type="button" data-area-go="' + a + '" aria-pressed="' + (a === area) + '">' + AREAS[a].name +
          (n ? ' <span class="badge" aria-label="' + n + (staff ? ' to mark' : ' to do') + '">' + n + '</span>' : '') + '</button>'; }).join('');
    });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-area-go]');
    if (!b || !D || (b.dataset.areaGo === area && $('view-choose').hidden)) return;
    var hadChoice = !$('view-choose').hidden;
    go(b.dataset.areaGo);
    if (!hadChoice) refresh();   // it may have been a while
  });

  // --- Loading everything -------------------------------------------------------------------------
  // Supabase sends at most 1,000 rows at a time, so long lists are read in pages.
  function fetchAll(query) {
    var size = 1000, rows = [];
    return (function next() {
      return query().range(rows.length, rows.length + size - 1).then(function (res) {
        if (res.error) return res;
        rows = rows.concat(res.data);
        return res.data.length < size ? { data: rows, error: null } : next();
      });
    })();
  }
  // The tutor library is long and rarely changes, so it's read once, then again only after a change to it.
  var bank = null;
  function loadBank() {
    if (!staff || bank) return Promise.resolve();
    return fetchAll(function () { return client.from('library').select('*').order('position', { ascending: true }).order('id', { ascending: true }); })
      .then(function (res) { bank = res.error ? null : res.data; });
  }
  function load() {
    var who = me.id;
    var q = [
      fetchAll(function () { return client.from('homework').select('*').order('created_at', { ascending: false }).order('id', { ascending: true }); }),
      fetchAll(function () { return client.from('submissions').select('*').order('id', { ascending: true }); }),
      fetchAll(function () { return client.from('homework_answers').select('*').order('homework_id', { ascending: true }); }),
      fetchAll(function () { return client.from('resources').select('*').order('created_at', { ascending: false }).order('id', { ascending: true }); }),
      fetchAll(function () { return client.from('messages').select('*').order('created_at', { ascending: true }).order('id', { ascending: true }); }),
      client.from('thread_reads').select('*'),
      client.from('notifications').select('*').order('created_at', { ascending: false }).limit(60),
      client.from('notification_prefs').select('*').eq('user_id', me.id),
    ];
    if (staff) q.push(
      fetchAll(function () { return client.from('profiles').select('*').order('full_name', { ascending: true }).order('id', { ascending: true }); }),
      fetchAll(function () { return client.from('homework_students').select('*').order('homework_id', { ascending: true }).order('student_id', { ascending: true }); }),
      fetchAll(function () { return client.from('tutor_notes').select('*').order('student_id', { ascending: true }); }),
      client.from('intro_bookings').select('*').gte('starts_at', new Date(Date.now() - 30 * 86400000).toISOString()).order('starts_at', { ascending: true }),
      client.from('availability_rules').select('*').eq('tutor_id', me.id).order('start_time', { ascending: true }),
      client.from('availability_changes').select('*').eq('tutor_id', me.id).gte('starts_at', new Date(Date.now() - 86400000).toISOString()),
      client.from('tutor_settings').select('*').eq('tutor_id', me.id)
    );
    else q.push(client.rpc('staff_names'));
    var extra = Promise.all([
      client.from('lessons').select('*').order('created_at', { ascending: true }),
      staff ? client.rpc('google_meet_status') : Promise.resolve({ data: null }),
      client.from('billing_accounts').select('*'),
      client.from('lesson_sessions').select('*').order('starts_at', { ascending: false }).limit(staff ? 400 : 120),
      client.from('business_settings').select('*'),
      staff ? client.from('message_templates').select('*').order('position', { ascending: true }).order('title', { ascending: true }) : Promise.resolve({ data: [] }),
      client.from('lesson_covers').select('*').gte('lesson_date', new Date(Date.now() - 45 * 86400000).toISOString().slice(0, 10)),
      fetchAll(function () { return client.from('exam_plans').select('*').order('student_id', { ascending: true }).order('course', { ascending: true }); }),
      fetchAll(function () { return client.from('paper_scores').select('*').order('student_id', { ascending: true }).order('course', { ascending: true }).order('paper', { ascending: true }); }),
      me.role === 'admin' ? client.from('last_seen').select('*') : Promise.resolve({ data: null }),
      // Jobs still to do, and ones ticked off in the last day
      me.role === 'admin' ? client.from('ceo_jobs').select('*').or('done_at.is.null,done_at.gte.' + new Date(Date.now() - 86400000).toISOString()).order('created_at', { ascending: true }) : Promise.resolve({ data: [] }),
    ]);
    return Promise.all([Promise.all(q), extra, loadBank()]).then(function (all) {
      if (!me || me.id !== who) return new Promise(function () {});   // they logged out while it was loading, so stop here
      var r = all[0];
      var answers = {};
      check(r[2]).forEach(function (a) { answers[a.homework_id] = a; });
      D = {
        homework: check(r[0]), submissions: check(r[1]), answers: answers, resources: check(r[3]),
        messages: check(r[4]), reads: check(r[5]), notifications: check(r[6]), prefs: check(r[7])[0] || null,
      };
      if (staff) {
        D.profiles = check(r[8]);
        D.assigned = check(r[9]);
        D.notes = check(r[10]);
        D.intros = check(r[11]);
        D.rules = check(r[12]);
        D.changes = check(r[13]);
        D.tutorSettings = check(r[14])[0] || { tutor_id: me.id, takes_intros: true, intro_meet_link: '' };
      } else {
        D.staffNames = check(r[8]) || [];
      }
      D.lessons = all[1][0].error ? [] : all[1][0].data;
      D.meet = all[1][1].data || { connected: false };
      D.billing = all[1][2].error ? [] : all[1][2].data;
      D.business = (!all[1][4].error && all[1][4].data && all[1][4].data[0]) || { late_cancel_percent: 100 };
      D.sessions = all[1][3].error ? [] : all[1][3].data;
      D.templates = all[1][5].error ? [] : all[1][5].data;
      D.covers = all[1][6].error ? [] : all[1][6].data;
      D.plans = all[1][7].error || all[1][8].error ? null : all[1][7].data;   // null: the tracker isn't set up yet, so it stays hidden
      D.papers = all[1][8].error ? [] : all[1][8].data;
      D.seen = all[1][9].error ? null : all[1][9].data;   // admins only
      D.jobs = all[1][10].error ? [] : all[1][10].data;
      ALL = { homework: D.homework, resources: D.resources, lessons: D.lessons };
      split();
    });
  }

  // After a change: reload, then redraw the open tab, keeping open sections and half-typed text.
  function refresh() {
    return load().then(function () { renderTab(tab, true); renderBadges(); drawSwitch(); });
  }

  // --- Names ----------------------------------------------------------------------------------------
  function profileOf(id) { return staff ? by(D.profiles, 'id', id)[0] : (id === me.id ? me : null); }
  function nameOf(id) {
    if (id === me.id) return 'You';
    if (staff) { var p = profileOf(id); return p ? (p.full_name || p.email) : 'Someone'; }
    var t = by(D.staffNames, 'id', id)[0];
    return t ? t.full_name : 'Your tutor';
  }
  var StudentsView = { whose: 'mine' };
  function students() { return D.profiles.filter(function (p) { return p.role === 'student'; }); }
  // A student's tutors, the main one first. Most have one; some are shared between two or more.
  function teamOf(p) {
    return p ? [p.tutor_id].concat(p.also_tutors || []).filter(function (id, i, a) { return id && a.indexOf(id) === i && (!staff || profileOf(id)); }) : [];
  }
  function isMine(p) { return teamOf(p).indexOf(me.id) >= 0; }
  function teamNames(p, sep, full) { return teamOf(p).map(function (id) { return id === me.id && staff ? 'you' : full ? nameOf(id) : firstName(nameOf(id)); }).join(sep || ' and '); }
  function staffList() { return D.profiles.filter(function (p) { return p.role !== 'student'; }); }
  function homeworkById(id) { return by(D.homework, 'id', id)[0]; }
  function submissionFor(hwId, studentId) {
    return D.submissions.filter(function (s) { return s.homework_id === hwId && s.student_id === studentId; })[0];
  }

  // --- Folding things away ------------------------------------------------------------------------
  // One look for everything that opens and closes: a title, a line underneath, and a chip or count on the right.
  // The text passed in is already escaped.
  function sum(title, sub, side) {
    return '<summary class="sum"><span class="sum-main"><span class="sum-title">' + title + '</span>' + (sub ? '<span class="sum-sub">' + sub + '</span>' : '') + '</span>' +
      (side ? '<span class="sum-side">' + side + '</span>' : '') + '</summary>';
  }
  function fold(key, title, sub, body, open) {
    return '<details class="fold" data-keep="' + esc(key) + '"' + (open ? ' open' : '') + '>' + sum(title, sub) + '<div class="fold-body">' + body + '</div></details>';
  }
  // The less common things you can do to a row, behind one "More" button
  function moreMenu(about, items) {
    items = items.filter(Boolean);
    return items.length ? '<details class="menu"><summary aria-label="More for ' + esc(about) + '">More</summary><div class="menu-list">' + items.join('') + '</div></details>' : '';
  }
  document.addEventListener('click', function (e) {
    document.querySelectorAll('details.menu[open]').forEach(function (m) {
      if (!m.contains(e.target) || e.target.closest('.menu-list button, .menu-list a')) m.open = false;
    });
  });
  document.addEventListener('keydown', function (e) {
    var m = e.key === 'Escape' && document.querySelector('details.menu[open]');
    if (m) { m.open = false; m.querySelector('summary').focus(); }
  });
  // Open something, and anything it's folded inside
  function unfold(el) { for (var d = el.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true; }

  // --- Keeping state when a section is redrawn ----------------------------------------------------
  // Anything with data-keep keeps its open/closed state or typed text, and focus stays where it was.
  // Only boxes someone has changed are kept. The rest show what's just been loaded, which another tutor may have saved.
  // With foldsOnly, only what's open is kept, so a form that has just been saved starts empty again.
  function changed(el) {
    if (el.type === 'checkbox' || el.type === 'radio') return el.checked !== el.defaultChecked;
    if (el.tagName !== 'SELECT') return el.value !== el.defaultValue.replace(/\r\n?/g, '\n');
    var was = 0;
    Array.prototype.forEach.call(el.options, function (o, i) { if (o.defaultSelected) was = i; });
    return el.selectedIndex !== was;
  }
  function keepState(root, draw, foldsOnly) {
    var saved = {}, focusKey = null, sel = null;
    root.querySelectorAll('[data-keep]').forEach(function (el) {
      var k = el.dataset.keep;
      if (el.tagName === 'DETAILS') saved[k] = { open: el.open };
      else if (!foldsOnly && el.type !== 'file' && 'value' in el && changed(el)) saved[k] = { value: el.value };
      if (el === document.activeElement) {
        focusKey = k;
        try { sel = [el.selectionStart, el.selectionEnd]; } catch (e) { sel = null; }
      }
    });
    draw();
    root.querySelectorAll('[data-keep]').forEach(function (el) {
      var s = saved[el.dataset.keep];
      if (!s) return;
      if ('open' in s) el.open = s.open; else el.value = s.value;
    });
    if (focusKey) {
      var f = root.querySelector('[data-keep="' + focusKey + '"]');
      if (f) { f.focus(); if (sel && sel[0] != null) try { f.setSelectionRange(sel[0], sel[1]); } catch (e) { /* not a text box */ } }
    }
  }

  // --- Tabs ---------------------------------------------------------------------------------------
  function panelOf(name) { return $((staff ? 't-' : 's-') + name); }
  // To mark sits inside Homework, and the message templates inside Resources
  var GROUP = { marking: 'homework', templates: 'resources' };
  function openTab(name, opts) {
    var view = $(staff ? 'view-staff' : 'view-student'), nav = $(staff ? 'staff-tabs' : 'student-tabs');
    if (!view.querySelector('.app-tabs [data-tab="' + name + '"], .sub-tabs [data-tab="' + name + '"]')) name = 'today';
    tab = name;
    var group = (staff && GROUP[name]) || name;
    nav.querySelectorAll('button[data-tab]').forEach(function (b) {
      if (b.dataset.tab === group) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
    showRest(nav, false);
    var here = nav.querySelector('[data-tab="' + group + '"]');
    nav.querySelector('.nav-more').classList.toggle('is-here', !!here.closest('.nav-rest'));   // on a phone, the page you're on is under More
    $((staff ? 'staff' : 'student') + '-title').textContent = name === 'today' ? 'Hi, ' + firstName(me.full_name) : here.querySelector('.nav-text').textContent;
    $((staff ? 'staff' : 'student') + '-date').hidden = name !== 'today';
    view.querySelectorAll('.sub-tabs').forEach(function (s) {
      s.hidden = s.dataset.group !== group;
      s.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.tab === name && (!b.dataset.resView || b.dataset.resView === Bank.view()))); });
    });
    var names = Array.prototype.map.call(view.querySelectorAll('.app-tabs [data-tab], .sub-tabs [data-tab]'), function (b) { return b.dataset.tab; });
    names.filter(function (n, i) { return names.indexOf(n) === i; }).forEach(function (other) {
      var panel = panelOf(other);
      panel.hidden = other !== name;
      // Empty the hidden tabs, so the same form is never on the page twice
      if (other !== name) {
        var dynamic = staff && { homework: 'staff-homework', students: 'staff-students', resources: 'staff-resources' }[other];
        if (staff && other === 'resources') $('staff-library').innerHTML = '';
        if (dynamic) $(dynamic).innerHTML = ''; else if (!staff || other !== 'homework') panel.innerHTML = '';
      }
    });
    renderTab(name, false, opts);
    renderBadges();
  }
  ['student-tabs', 'staff-tabs', 'hw-views', 'res-views'].forEach(function (id) {
    $(id).addEventListener('click', function (e) {
      var b = e.target.closest('button[data-tab]');
      if (!b) return;
      if (b.dataset.resView) Bank.setView(b.dataset.resView);
      openTab(b.dataset.tab);
      window.scrollTo(0, 0);
    });
  });
  // "More", in the bar along the bottom of a phone
  function showRest(nav, on) {
    nav.classList.toggle('is-open', on);
    nav.querySelector('.nav-more').setAttribute('aria-expanded', String(on));
  }
  document.addEventListener('click', function (e) {
    document.querySelectorAll('.app-tabs').forEach(function (nav) {
      var more = e.target.closest('.nav-more');
      if (more && nav.contains(more)) showRest(nav, !nav.classList.contains('is-open'));
      else if (!e.target.closest('.nav-rest')) showRest(nav, false);
    });
  });
  document.addEventListener('keydown', function (e) {
    var nav = e.key === 'Escape' && document.querySelector('.app-tabs.is-open');
    if (nav) { showRest(nav, false); nav.querySelector('.nav-more').focus(); }
  });

  function renderTab(name, keep, opts) {
    var root = panelOf(name);
    if (!root || !D) return;
    var draw = function () { (staff ? StaffViews : StudentViews)[name](root, opts || {}); };
    if (keep) keepState(root, draw); else draw();
    renderSummary();
  }

  // Go to whatever a notification or email link is about
  function goTo(t) {
    var other = t.hw && by(ALL.homework, 'id', t.hw)[0];
    if (other && !inArea(other.subject)) return go(areaOfSubject(other.subject), t);
    if (t.tab === 'messages') {
      if (staff) Threads.open = t.student || Threads.open;
      openTab('messages');
      return;
    }
    if (t.tab === 'marking' && staff) {
      openTab('marking');
      var sub = t.hw && t.student && submissionFor(t.hw, t.student), pile = sub && $('sub-' + sub.id);
      if (pile) { unfold(pile); pile.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
      return;
    }
    if (t.tab === 'settings') { openTab('settings'); return; }
    if (t.tab === 'intros' && staff) { openTab('intros'); reveal('ic-' + t.open); return; }
    if (t.tab === 'lessons' && staff) { if (t.google) Lessons.setFlash(t.google); openTab('lessons'); reveal(t.open); return; }
    if (t.tab === 'students' && staff && t.student) {
      StudentsView.whose = isMine(profileOf(t.student)) ? 'mine' : 'all';
      openTab('students'); reveal(t.open || 'stu-' + t.student); return;
    }
    if (t.hw) {
      if (!staff) {
        var s = submissionFor(t.hw, me.id);
        HwFilter.current = !s ? 'todo' : s.marked_at ? 'marked' : 'handed';
      }
      openTab('homework');
      var el = document.getElementById('hw-' + t.hw);
      if (el) {
        unfold(el);
        el.scrollIntoView({ block: 'start', behavior: 'smooth' });
        el.classList.add('is-flash');
        setTimeout(function () { el.classList.remove('is-flash'); }, 1600);
      }
      return;
    }
    openTab(t.tab || 'today');
  }
  // Open one folded row by its key, and move to it
  function reveal(key) {
    var el = key && panelOf(tab).querySelector('[data-keep="' + key + '"]');
    if (el) { unfold(el); el.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  }

  // --- Badges and the date -----------------------------------------------------------------
  function unreadIn(studentId, hwId) {
    var read = D.reads.filter(function (r) { return r.student_id === studentId; })[0];
    var since = read ? read.last_read_at : '1970-01-01';
    return D.messages.filter(function (m) {
      return m.student_id === studentId && m.sender_id !== me.id && m.created_at > since && (hwId === undefined || m.homework_id === hwId);
    }).length;
  }
  function unreadMessages() {
    if (!staff) return unreadIn(me.id);
    return students().reduce(function (n, p) { return n + unreadIn(p.id); }, 0);
  }
  function toMark() {
    return D.submissions.filter(function (s) { return !s.marked_at && homeworkById(s.homework_id); });
  }
  function setBadge(name, n) {
    document.querySelectorAll('[data-badge="' + name + '"]').forEach(function (b) {
      b.hidden = !n; b.textContent = n > 99 ? '99+' : n;
    });
  }
  function renderBadges() {
    if (!D) return;
    var unreadNotes = D.notifications.filter(function (n) { return !n.read_at; }).length;
    var bell = $('bell-count');
    bell.hidden = !unreadNotes; bell.textContent = unreadNotes > 99 ? '99+' : unreadNotes;
    $('bell').setAttribute('aria-label', unreadNotes ? 'Notifications, ' + unreadNotes + ' unread' : 'Notifications');
    setBadge('messages', unreadMessages());
    if (staff) {
      setBadge('marking', toMark().length);
      setBadge('lessons', Pay.toCheck());
      setBadge('intros', Intros.upcoming().filter(function (b) { return b.tutor_id === me.id || b.needs_cover; }).length);
    }
    else setBadge('homework', StudentViews.counts().todo);
  }
  // The date, under your name on the Today page
  function renderSummary() { $((staff ? 'staff' : 'student') + '-date').textContent = Lessons.dayLabel(Lessons.today(), 'full'); }

  // --- Notifications (the bell) -----------------------------------------------------------------------
  function renderNotifications() {
    var list = D ? D.notifications : [];
    $('notif-list').innerHTML = list.length ? list.map(function (n) {
      return '<button type="button" class="notif' + (n.read_at ? '' : ' is-unread') + '" data-id="' + esc(n.id) + '">' +
        '<span class="notif-dot" aria-hidden="true"></span><span class="notif-text">' +
        '<strong>' + esc(n.title) + '</strong>' + (n.body ? '<span>' + esc(n.body) + '</span>' : '') +
        '<time datetime="' + esc(n.created_at) + '">' + esc(formatWhen(n.created_at)) + '</time></span></button>';
    }).join('') : '<p class="empty">Nothing yet. You\'ll see new homework, marks and messages here.</p>';
    $('notif-read-all').hidden = !list.some(function (n) { return !n.read_at; });
  }
  function openNotifications() {
    renderNotifications();
    $('notif-panel').hidden = false;
    $('bell').setAttribute('aria-expanded', 'true');
  }
  function closeNotifications() {
    $('notif-panel').hidden = true;
    $('bell').setAttribute('aria-expanded', 'false');
  }
  $('bell').addEventListener('click', function (e) {
    e.stopPropagation();
    if ($('notif-panel').hidden) openNotifications(); else closeNotifications();
  });
  document.addEventListener('click', function (e) {
    if (!$('notif-panel').hidden && !e.target.closest('#notif-panel') && !e.target.closest('#bell')) closeNotifications();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('notif-panel').hidden) { closeNotifications(); $('bell').focus(); } });

  function markRead(ids) {
    var now = new Date().toISOString();
    D.notifications.forEach(function (n) { if (ids.indexOf(n.id) !== -1 && !n.read_at) n.read_at = now; });
    renderBadges();
    if (!$('notif-panel').hidden) renderNotifications();
    if (!ids.length) return Promise.resolve();
    return client.from('notifications').update({ read_at: now }).in('id', ids).then(function () {});
  }
  $('notif-read-all').addEventListener('click', function () {
    markRead(D.notifications.filter(function (n) { return !n.read_at; }).map(function (n) { return n.id; }));
  });
  $('notif-list').addEventListener('click', function (e) {
    var b = e.target.closest('.notif');
    if (!b) return;
    var n = by(D.notifications, 'id', b.dataset.id)[0];
    if (!n) return;
    markRead([n.id]);
    closeNotifications();
    if (n.kind === 'message') goTo({ tab: 'messages', student: n.student_id });
    else if (n.kind === 'handed_in') goTo({ tab: 'marking', hw: n.homework_id, student: n.student_id });
    else if (n.kind === 'intro_booked') goTo({ tab: 'intros' });
    else if (n.kind === 'lesson_check' || n.kind === 'payment') goTo({ tab: staff ? 'lessons' : 'payments' });
    else if (n.kind === 'lesson_cancelled') goTo({ tab: staff ? 'lessons' : 'today' });
    else if (n.kind === 'account_review') goTo({ tab: 'students' });
    else goTo({ tab: 'homework', hw: n.homework_id });
  });

  // --- Live updates ---------------------------------------------------------------------------------
  // New messages and notifications arrive straight away where Supabase Realtime is available,
  // and every minute otherwise.
  var liveTimer = null;
  // Safe to redraw a tab unless someone is typing in it, has chosen a file to upload, or has left something half done:
  // a pop-out form still open, or a box or tick changed and not saved (data-keep ones look after themselves)
  function safeToRedraw(root) {
    if (!root || root.hidden) return false;
    var active = document.activeElement;
    if (active && root.contains(active) && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return false;
    if (root.querySelector('.cancel-form, .acct-form, .pay-share, [data-tpl-form]')) return false;
    return !Array.prototype.some.call(root.querySelectorAll('input, textarea, select'), function (i) {
      if (i.type === 'file') return i.files && i.files.length;
      return !i.dataset.keep && !i.closest('[inert]') && changed(i);
    });
  }
  function liveSoon() {
    clearTimeout(liveTimer);
    liveTimer = setTimeout(function () {
      if (!D) return;
      // Reload everything (it's small), so new hand-ins, marks and homework show up too, not just messages.
      load().then(function () {
        renderBadges();
        renderSummary();
        if (!$('notif-panel').hidden) renderNotifications();
        var root = panelOf(tab);
        if (tab !== 'messages' && tab !== 'settings' && tab !== 'intros' && safeToRedraw(root)) renderTab(tab, true);
        else if (tab === 'intros' && safeToRedraw(root)) Intros.renderBookings();
        else Threads.refreshAll();
        if (staff) StaffViews.refreshInbox();
        if (staff && Threads.open && tab === 'messages' && unreadIn(Threads.open)) Threads.markRead(Threads.open);
        if (!staff && tab === 'messages' && unreadIn(me.id)) Threads.markRead(me.id);
      }).catch(function () {});
    }, 400);
  }
  function startLive() {
    stopLive();
    try {
      live = client.channel('pmt-' + me.id)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + me.id }, liveSoon)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, liveSoon)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'lessons' }, liveSoon)
        .subscribe();
    } catch (e) { live = null; }
    poll = setInterval(function () { if (!document.hidden) { hereNow(); liveSoon(); if (Date.now() - lastLook > 290000) lookForUpdate(); } }, 60000);
    hereNow(); lookForUpdate();
    document.addEventListener('visibilitychange', onVisible);
  }
  function onVisible() { if (!document.hidden && D) { hereNow(); liveSoon(); lookForUpdate(); } }
  // --- Refreshing, and noticing when the portal has been updated ---
  // The site can hand out an old copy of this page for ten minutes, so both of these ask for it under an address nobody has used yet.
  function stampsIn(html) { return (html.match(/\/(?:styles\.css|papers\.js|portal\.js)\?v=\w+/g) || []).sort().join(' '); }
  var ourStamps = stampsIn(document.documentElement.outerHTML), lastLook = 0;
  function lookForUpdate() {
    if (!me || $('update-bar').innerHTML || Date.now() - lastLook < 60000) return;
    lastLook = Date.now();
    fetch(location.pathname + '?check=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (html) {
      var now = stampsIn(html);
      if (me && now && now !== ourStamps) $('update-bar').innerHTML = '<span>The portal has been updated.</span><button type="button" class="btn btn-small" data-refresh>Refresh</button>';
    }).catch(function () { /* offline: look again later */ });
  }
  function freshPage() {
    var typed = Array.prototype.some.call(document.querySelectorAll('#main input, #main textarea'), function (i) {
      if (!i.offsetParent || i.type === 'search' || /^(checkbox|radio|hidden)$/.test(i.type)) return false;
      return i.type === 'file' ? i.files.length > 0 : i.value !== i.defaultValue;
    });
    if (typed && !confirm('You\'ve typed something that isn\'t saved or sent yet. Refresh anyway?')) return;
    location.replace(location.pathname + '?go=' + encodeURIComponent(D ? tab : 'today') + '&r=' + Date.now());
  }
  $('refresh').addEventListener('click', freshPage);
  $('update-bar').addEventListener('click', function (e) { if (e.target.closest('[data-refresh]')) freshPage(); });

  // Notes that you're on, so an admin can see who has been online. It never matters if it fails.
  function hereNow() { client.rpc('i_am_here').then(function () {}, function () {}); }
  // "Online now", "Last online today, 18:33" or "Not logged in yet". Blank unless you're an admin.
  function seenChip(id) {
    if (!D.seen) return '';
    var row = by(D.seen, 'user_id', id)[0];
    if (!row) return '<span class="seen">Not logged in yet</span>';
    if (Date.now() - new Date(row.seen_at) < 3 * 60000) return '<span class="seen is-on">Online now</span>';
    var when = formatWhen(row.seen_at);
    return '<span class="seen">Last online ' + esc(/^\d\d:/.test(when) ? 'today, ' + when : when.replace(/^Yesterday /, 'yesterday, ')) + '</span>';
  }
  function stopLive() {
    if (live) { try { client.removeChannel(live); } catch (e) { /* already gone */ } live = null; }
    clearInterval(poll); poll = null;
    document.removeEventListener('visibilitychange', onVisible);
  }

  // --- Logging in and passwords -------------------------------------------------------------------
  $('login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var form = e.target;
    var email = $('login-email').value.trim(), password = $('login-password').value;
    if (!email || !password) return say(form, 'Enter your email and password.', 'error');
    busy(form, true); say(form, 'Logging in…');
    client.auth.signInWithPassword({ email: email, password: password }).then(function (res) {
      busy(form, false);
      if (res.error) return say(form, friendly(res.error), 'error');
      say(form, '');
      form.reset();
      enter();
    });
  });

  $('forgot-open').addEventListener('click', function () {
    $('forgot-email').value = $('login-email').value;
    say($('forgot-form'), '');
    show('forgot');
  });
  $('forgot-close').addEventListener('click', function () { show('login'); });
  $('forgot-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var form = e.target, email = $('forgot-email').value.trim();
    if (!email) return say(form, 'Enter your email.', 'error');
    busy(form, true); say(form, 'Sending…');
    client.auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/portal' }).then(function (res) {
      busy(form, false);
      if (res.error) return say(form, friendly(res.error), 'error');
      say(form, 'If that email has an account, a reset link is on its way.', 'success');
    });
  });

  function changePassword() {
    passwordReturn = staff ? 'staff' : 'student';
    $('password-form').reset();
    say($('password-form'), '');
    show('password');
  }
  $('password-cancel').addEventListener('click', function () {
    if (passwordReturn) show(passwordReturn); else enter();
  });
  $('password-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var form = e.target, a = $('new-password').value, b = $('new-password-again').value;
    if (a.length < 8) return say(form, 'Use at least 8 characters.', 'error');
    if (a !== b) return say(form, 'Those passwords don\'t match.', 'error');
    busy(form, true); say(form, 'Saving…');
    client.auth.updateUser({ password: a }).then(function (res) {
      busy(form, false);
      if (res.error) return say(form, friendly(res.error), 'error');
      form.reset();
      say(form, '');
      if (passwordReturn && D) show(passwordReturn); else enter();
    });
  });

  $('log-out').addEventListener('click', function () { client.auth.signOut(); });

  // --- Files --------------------------------------------------------------------------------------
  function download(path, name, button) {
    if (button) button.disabled = true;
    client.storage.from(BUCKET).createSignedUrl(path, 120, { download: name || true }).then(function (res) {
      if (button) button.disabled = false;
      if (res.error) return alertInline(button, friendly(res.error));
      location.href = res.data.signedUrl;
    });
  }
  function alertInline(near, message) {
    var p = document.createElement('p');
    p.className = 'form-status is-error';
    p.textContent = message;
    if (near && near.parentNode) near.parentNode.insertBefore(p, near.nextSibling);
  }
  // Phone photos are 3 to 8 MB. Shrinking them to 2000 px JPEGs (about 300 to 600 KB) keeps
  // handwriting sharp and stretches the free plan's 1 GB of storage roughly ten times further.
  var SHRINK = { max: 2000, quality: 0.82, over: 700 * 1024 };
  function shrinkImage(file) {
    if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) || file.size < SHRINK.over || !window.createImageBitmap) return Promise.resolve(file);
    return createImageBitmap(file, { imageOrientation: 'from-image' }).then(function (bmp) {
      var k = Math.min(1, SHRINK.max / Math.max(bmp.width, bmp.height));
      var c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      var g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); // transparent PNGs get a white page, not black
      g.drawImage(bmp, 0, 0, c.width, c.height);
      if (bmp.close) bmp.close();
      return new Promise(function (done) { c.toBlob(done, 'image/jpeg', SHRINK.quality); });
    }).then(function (blob) {
      if (!blob || blob.size >= file.size) return file;
      return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg', lastModified: Date.now() });
    }).catch(function () { return file; }); // anything odd: upload the original
  }
  // The name shown and downloaded matches what was stored (a shrunk photo becomes .jpg).
  function storedName(path, name) {
    return /\.jpg$/.test(path) && !/\.jpe?g$/i.test(name) ? name.replace(/\.[^.]+$/, '') + '.jpg' : name;
  }
  function upload(path, file) {
    return shrinkImage(file).then(function (f) {
      if (f !== file) path = path.replace(/\.[^.\/]+$/, '') + '.jpg';
      return client.storage.from(BUCKET).upload(path, f, { upsert: false, contentType: f.type || undefined });
    }).then(function (res) {
      if (res.error) throw res.error;
      return path;
    });
  }
  function uploadAll(folder, files) {
    return Promise.all(files.map(function (f) {
      return upload(folder + safeFileName(f.name), f).then(function (path) { return { path: path, name: storedName(path, f.name) }; });
    }));
  }
  function fileButton(path, name, label) {
    return '<button type="button" class="file-link" data-path="' + esc(path) + '" data-name="' + esc(name) + '" title="' + esc(name) + '"><span>' + esc(label || name) + '</span></button>';
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('.file-link[data-path]');
    if (b) download(b.dataset.path, b.dataset.name, b);
  });

  // --- Conversations ---------------------------------------------------------------------------------
  // One conversation per student. Comments on a piece of homework are messages with that homework attached,
  // so they show under the homework and in the full conversation.
  var Threads = {
    open: null,   // tutors: the student whose conversation is open
    messagesFor: function (studentId, hwId) {
      return D.messages.filter(function (m) { return m.student_id === studentId && (hwId == null || m.homework_id === hwId); });
    },
    list: function (studentId, hwId) {
      var list = Threads.messagesFor(studentId, hwId);
      if (!list.length) return '<p class="thread-empty">' + (hwId ? 'No comments yet. Ask a question or leave a note about this homework.' : (staff ? 'No messages yet. Say hello.' : 'No messages yet. Ask your tutor anything about your work.')) + '</p>';
      var read = D.reads.filter(function (r) { return r.student_id === studentId; })[0];
      var since = read ? read.last_read_at : '1970-01-01';
      return list.map(function (m) {
        var mine = m.sender_id === me.id;
        var hw = !hwId && m.homework_id ? by(ALL.homework, 'id', m.homework_id)[0] : null;   // it may be in the other half
        return '<div class="msg' + (mine ? ' is-mine' : '') + (!mine && m.created_at > since ? ' is-new' : '') + '">' +
          '<p class="msg-meta"><strong>' + esc(nameOf(m.sender_id)) + '</strong> <time datetime="' + esc(m.created_at) + '">' + esc(formatWhen(m.created_at)) + '</time></p>' +
          (hw ? '<button type="button" class="msg-about" data-hw="' + esc(hw.id) + '">About: ' + esc(hw.title) + '</button>' : '') +
          (m.body ? '<p class="msg-body">' + multiline(m.body) + '</p>' : '') +
          ((m.files || []).length ? '<p class="msg-files">' + m.files.map(function (f) { return fileButton(f.path, f.name); }).join('') + '</p>' : '') +
          '</div>';
      }).join('');
    },
    // The whole thing: messages plus a box to write in. hwId fixes the homework; otherwise the writer can pick one.
    html: function (studentId, hwId, opts) {
      opts = opts || {};
      var key = studentId + '-' + (hwId || 'all');
      var hwChoices = '';
      if (!hwId && !opts.noChoice) {
        var mine = staff ? by(D.assigned, 'student_id', studentId).map(function (a) { return homeworkById(a.homework_id); }).filter(Boolean)
          : D.homework.slice();
        mine.sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); });
        if (mine.length) hwChoices = '<select class="msg-hw" aria-label="What is this about?" data-keep="hw-' + key + '"><option value="">General message</option>' +
          mine.slice(0, 30).map(function (h) { return '<option value="' + esc(h.id) + '">About: ' + esc(h.title) + '</option>'; }).join('') + '</select>';
      }
      return '<div class="thread' + (opts.compact ? ' is-compact' : '') + '" data-student="' + esc(studentId) + '" data-hw="' + esc(hwId || '') + '">' +
        '<div class="thread-list" role="log" aria-live="polite">' + Threads.list(studentId, hwId) + '</div>' +
        '<form class="msg-form" novalidate>' +
          '<label class="visually-hidden" for="msg-' + esc(key) + '">' + (hwId ? 'Add a comment' : 'Write a message') + '</label>' +
          '<textarea id="msg-' + esc(key) + '" rows="2" maxlength="5000" data-keep="msg-' + esc(key) + '" placeholder="' + (hwId ? 'Add a comment about this homework' : 'Write a message') + '"></textarea>' +
          '<div class="msg-actions">' + hwChoices +
            '<label class="msg-attach"><input type="file" multiple accept=".pdf,image/*,.doc,.docx,.ppt,.pptx"><span>Attach</span></label>' +
            '<button class="btn btn-small" type="submit">Send</button>' +
          '</div>' +
          '<p class="form-status" role="status" aria-live="polite"></p>' +
        '</form></div>';
    },
    // Redraw just the messages (not the writing boxes) wherever conversations are on screen
    refreshAll: function () {
      document.querySelectorAll('.thread').forEach(function (t) {
        var list = t.querySelector('.thread-list');
        var atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
        list.innerHTML = Threads.list(t.dataset.student, t.dataset.hw || undefined);
        if (atBottom) list.scrollTop = list.scrollHeight;
      });
      document.querySelectorAll('[data-comment-count]').forEach(function (el) {
        var p = el.dataset.commentCount.split('|');
        var n = Threads.messagesFor(p[0], p[1]).length, u = unreadIn(p[0], p[1]);
        el.textContent = n ? '(' + n + (u ? ', ' + u + ' new' : '') + ')' : '';
      });
    },
    scrollDown: function (root) {
      (root || document).querySelectorAll('.thread-list').forEach(function (l) { l.scrollTop = l.scrollHeight; });
    },
    markRead: function (studentId) {
      var now = new Date().toISOString();
      var existing = D.reads.filter(function (r) { return r.student_id === studentId; })[0];
      if (existing) existing.last_read_at = now; else D.reads.push({ user_id: me.id, student_id: studentId, last_read_at: now });
      var notes = D.notifications.filter(function (n) { return n.kind === 'message' && n.student_id === studentId && !n.read_at; }).map(function (n) { return n.id; });
      markRead(notes);
      renderBadges();
      return client.from('thread_reads').upsert({ user_id: me.id, student_id: studentId, last_read_at: now }, { onConflict: 'user_id,student_id' }).then(function () {});
    },
  };

  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form.classList.contains('msg-form')) return;
    e.preventDefault();
    var thread = form.closest('.thread');
    var studentId = thread.dataset.student;
    var hwSelect = form.querySelector('.msg-hw');
    var hwId = thread.dataset.hw || (hwSelect && hwSelect.value) || null;
    var box = form.querySelector('textarea');
    var body = box.value.trim();
    var files = Array.prototype.slice.call(form.querySelector('input[type="file"]').files);
    if (!body && !files.length) return say(form, 'Write a message or attach a file.', 'error');
    busy(form, true); say(form, files.length ? 'Uploading…' : '');
    uploadAll('messages/' + studentId + '/', files).then(function (uploaded) {
      return client.from('messages').insert({ student_id: studentId, homework_id: hwId, body: body, files: uploaded }).select().single();
    }).then(function (res) {
      var m = check(res);
      busy(form, false);
      say(form, '');
      box.value = '';
      form.querySelector('input[type="file"]').value = '';
      form.querySelector('.msg-attach').classList.remove('has-files');
      form.querySelector('.msg-attach span').textContent = 'Attach';
      if (!D.messages.some(function (x) { return x.id === m.id; })) D.messages.push(m);
      Threads.refreshAll();
      Threads.scrollDown(thread);
      Threads.markRead(studentId);
      if (staff) StaffViews.refreshInbox();
    }).catch(function (err) {
      busy(form, false);
      say(form, friendly(err), 'error');
    });
  });
  // Enter sends, Shift+Enter starts a new line (on a keyboard; phones keep the normal return key)
  document.addEventListener('keydown', function (e) {
    var t = e.target;
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || !t.closest || !t.closest('.msg-form') || t.tagName !== 'TEXTAREA') return;
    if (window.matchMedia('(pointer: coarse)').matches) return;
    e.preventDefault();
    // requestSubmit is missing on older iPads (Safari before 16), so fall back to a submit event.
    if (t.form.requestSubmit) t.form.requestSubmit();
    else t.form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  document.addEventListener('change', function (e) {
    if (e.target.matches('.msg-attach input')) {
      var n = e.target.files.length;
      e.target.parentNode.classList.toggle('has-files', n > 0);
      e.target.nextElementSibling.textContent = n ? plural(n, 'file') : 'Attach';
    }
  });
  document.addEventListener('click', function (e) {
    var about = e.target.closest('.msg-about');
    if (about) goTo({ tab: 'homework', hw: about.dataset.hw });
  });
  // Opening the comments on a piece of homework counts as reading them
  document.addEventListener('toggle', function (e) {
    var d = e.target;
    if (d.classList && d.classList.contains('comments') && d.open) {
      Threads.scrollDown(d);
      if (unreadIn(d.dataset.student, d.dataset.hw)) Threads.markRead(d.dataset.student);
    }
  }, true);

  function newComments(studentId, hwId) {
    var u = unreadIn(studentId, hwId);
    return u ? '<span class="chip-status is-soon">' + plural(u, 'new comment') + '</span>' : '';
  }
  function commentsBlock(studentId, hwId, label) {
    var n = Threads.messagesFor(studentId, hwId).length, u = unreadIn(studentId, hwId);
    return '<details class="comments" data-keep="c-' + esc(studentId + '-' + hwId) + '" data-student="' + esc(studentId) + '" data-hw="' + esc(hwId) + '">' +
      '<summary>' + esc(label || 'Comments') + ' <span class="portal-muted" data-comment-count="' + esc(studentId + '|' + hwId) + '">' + (n ? '(' + n + (u ? ', ' + u + ' new' : '') + ')' : '') + '</span></summary>' +
      Threads.html(studentId, hwId, { compact: true }) + '</details>';
  }

  // --- Email settings (both) ---------------------------------------------------------------------------
  function settingsHtml(options) {
    var p = D.prefs || {};
    var on = function (k) { return p[k] === undefined || p[k] === null ? true : p[k]; };
    return '<div class="portal-grid">' +
      '<form class="window settings-form" id="settings-form" novalidate><div class="window-bar"><span class="window-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="window-title">Emails</span></div>' +
      '<div class="form"><fieldset class="field"><legend>Email me when&hellip;</legend><div class="toggles">' +
      options.map(function (o) {
        return '<label class="toggle"><input type="checkbox" name="' + o[0] + '"' + (on(o[0]) ? ' checked' : '') + '><span><strong>' + esc(o[1]) + '</strong><span class="portal-muted portal-small">' + esc(o[2]) + '</span></span></label>';
      }).join('') + '</div></fieldset>' +
      '<p class="portal-muted portal-small">Emails go to ' + esc(me.email) + '. You\'ll always see everything under the bell at the top of the page.</p>' +
      '<button class="btn btn-small" type="submit">Save</button><p class="form-status" role="status" aria-live="polite"></p></div></form>' +
      '<div class="stack"><div class="portal-note"><h2>Your account</h2><p class="portal-muted">' + esc(me.full_name || '') + ' &middot; ' + esc(me.email) + '</p>' +
      '<p><button type="button" class="btn btn-small btn-ghost" id="settings-password">Change password</button></p></div>' +
      (staff ? '' : studentInfoNote()) + '</div></div>';
  }
  function studentInfoNote() {
    var tutor = teamNames(me, ' and ', true);
    return '<div class="portal-note"><h2>Your tutor and updates</h2>' +
      '<p class="portal-muted">' + (tutor ? 'Your tutor' + (teamOf(me).length > 1 ? 's are ' : ' is ') + esc(tutor) + '.' : 'Your tutor will be added soon.') + '</p>' +
      (me.parent_updates && me.parent_email ? '<p class="portal-muted">' + esc(me.parent_name || 'Your parent or guardian') + ' (' + esc(me.parent_email) + ') also gets emails about new homework, reminders and marks. Ask your tutor if this needs changing.</p>' : '') +
      '</div>';
  }
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (form.id !== 'settings-form') return;
    e.preventDefault();
    var row = { user_id: me.id, updated_at: new Date().toISOString() };
    form.querySelectorAll('input[type="checkbox"]').forEach(function (c) { row[c.name] = c.checked; });
    busy(form, true); say(form, 'Saving…');
    client.from('notification_prefs').upsert(row, { onConflict: 'user_id' }).select().single().then(function (res) {
      busy(form, false);
      if (res.error) return say(form, friendly(res.error), 'error');
      D.prefs = res.data;
      say(form, 'Saved.', 'success');
    });
  });
  document.addEventListener('click', function (e) { if (e.target.id === 'settings-password') changePassword(); });

  // ====================================================================================================
  // Students
  // ====================================================================================================
  var HwFilter = { current: 'todo', subject: 'all' };

  var StudentViews = {
    today: function (root) { root.innerHTML = Today.student(); },

    statusOf: function (h) {
      var s = submissionFor(h.id, me.id);
      return !s ? 'todo' : s.marked_at ? 'marked' : 'handed';
    },
    counts: function () {
      var c = { todo: 0, handed: 0, marked: 0, missing: 0, dueSoon: 0 };
      if (!D) return c;
      D.homework.forEach(function (h) {
        var st = StudentViews.statusOf(h);
        c[st] += 1;
        if (st === 'todo' && h.due_date) {
          var n = daysUntil(h.due_date);
          if (n < 0) c.missing += 1; else if (n <= 3) c.dueSoon += 1;
        }
      });
      return c;
    },

    homework: function (root) {
      var subjects = (me.subjects || []);
      if (!subjects.length && !D.homework.length) {
        root.innerHTML = '<p class="empty">Your tutor hasn\'t added your subjects yet. Your homework will appear here.</p>';
        return;
      }
      var c = StudentViews.counts();
      var f = HwFilter.current;
      var list = D.homework.filter(function (h) {
        return StudentViews.statusOf(h) === f && (HwFilter.subject === 'all' || h.subject === HwFilter.subject);
      });
      if (f === 'todo') list.sort(function (a, b) { return String(a.due_date || '9999').localeCompare(String(b.due_date || '9999')); });
      else if (f === 'handed') list.sort(function (a, b) { return String(submissionFor(b.id, me.id).submitted_at).localeCompare(String(submissionFor(a.id, me.id).submitted_at)); });
      else list.sort(function (a, b) { return String(submissionFor(b.id, me.id).marked_at).localeCompare(String(submissionFor(a.id, me.id).marked_at)); });
      var subjectsUsed = SUBJECTS.filter(function (s) { return D.homework.some(function (h) { return h.subject === s.id; }); });
      var empty = { todo: 'Nothing to do. Nice work.', handed: 'Nothing waiting to be marked.', marked: 'Nothing marked yet.' }[f];
      root.innerHTML = '<div class="toolbar">' +
        '<div class="seg" role="tablist" aria-label="Show">' +
          [['todo', 'To do', c.todo], ['handed', 'Handed in', c.handed], ['marked', 'Marked', c.marked]].map(function (t) {
            return '<button type="button" role="tab" data-filter="' + t[0] + '" aria-selected="' + (t[0] === f) + '">' + t[1] + ' <span class="seg-count">' + t[2] + '</span></button>';
          }).join('') + '</div>' +
        (subjectsUsed.length > 1 ? '<label class="toolbar-select"><span class="visually-hidden">Subject</span><select id="hw-subject-filter"><option value="all">All subjects</option>' +
          subjectsUsed.map(function (s) { return '<option value="' + s.id + '"' + (HwFilter.subject === s.id ? ' selected' : '') + '>' + esc(s.name) + '</option>'; }).join('') + '</select></label>' : '') +
        '</div>' +
        '<div class="stack" id="student-homework">' + (list.length ? list.map(function (h, i) { return StudentViews.card(h, list.length === 1 || (f === 'todo' && i === 0)); }).join('') : '<p class="empty">' + empty + '</p>') + '</div>';
      root.querySelectorAll('[data-filter]').forEach(function (b) {
        b.addEventListener('click', function () { HwFilter.current = b.dataset.filter; renderTab('homework'); });
      });
      var sel = root.querySelector('#hw-subject-filter');
      if (sel) sel.addEventListener('change', function () { HwFilter.subject = sel.value; renderTab('homework'); });
    },

    // The next weekly lesson, with its Google Meet button and a way to cancel. Cancelled ones are skipped. At the top of the Today page.
    nextLesson: function () {
      var all = Lessons.coming(D.lessons || [], 35);
      var next = all.filter(function (r) { return !r.cancel; })[0];
      var mine = (D.sessions || []).filter(function (x) { return x.student_id === me.id && areaOfText(x.subject) === area && Pay.pendingCancel(x) && new Date(x.starts_at) > new Date(); })
        .sort(function (a, b) { return new Date(a.starts_at) - new Date(b.starts_at); });
      var cancelled = mine.length ? '<ul class="next-cancelled">' + mine.map(function (x) {
        return '<li>You cancelled <strong>' + esc(Pay.when(x.starts_at)) + '</strong>. <button type="button" class="text-button" data-undo-cancel="' + esc(x.id) + '">Undo</button></li>';
      }).join('') + '</ul>' : '';
      if (!next) return cancelled ? '<div class="next-lesson-wrap">' + cancelled + '</div>' : '';
      var l = next.l, start = next.start;
      return '<div class="next-lesson-wrap"><div class="next-lesson' + (next.live ? ' is-live' : '') + '"><div><p class="next-lesson-label">' + (next.live ? 'Your lesson is starting' : 'Your next lesson') + '</p>' +
        '<p class="next-lesson-when">' + esc(next.live ? 'Now' : Lessons.dayLabel(next.key)) + ', ' + esc(Lessons.clock(start)) + ' to ' + esc(Lessons.clock(start + l.minutes)) + '</p>' +
        '<p class="portal-muted portal-small">' + esc(l.subject || 'Maths') + ' with ' + esc(next.open ? teamNames(me, ' or ') : nameOf(next.tutor)) + (next.tutor !== l.tutor_id && !next.shared ? ', this time only' : '') + ' &middot; same link every week</p>' +
        '<p class="portal-muted portal-small">Sign in to a Google account before you join (any one will do), and you\'ll go straight in.</p></div>' +
        '<div class="next-lesson-acts">' + (l.meet_link ? '<a class="btn btn-join" href="' + esc(l.meet_link) + '" target="_blank" rel="noopener">Join on Google Meet</a>'
          : '<p class="portal-muted portal-small">Your Google Meet link will appear here.</p>') +
        '<button type="button" class="btn btn-ghost btn-cant" data-cancel-open data-lesson="' + esc(l.id) + '">Can\'t make it?</button></div></div>' + cancelled + '</div>';
    },

    dueText: function (h) {
      if (!h.due_date) return 'No due date';
      var n = daysUntil(h.due_date);
      return n < 0 ? 'Missing: due ' + formatDate(h.due_date) : n === 0 ? 'Due today' : n === 1 ? 'Due tomorrow' : n <= 7 ? 'Due in ' + n + ' days' : 'Due ' + formatDate(h.due_date);
    },
    // Folded to one line, so the whole list fits on the screen. The most urgent one is open.
    card: function (h, open) {
      var s = submissionFor(h.id, me.id);
      var status, chip;
      if (s && s.marked_at) { status = 'marked'; chip = 'Marked' + (totalMark(s.self_mark, s.mark) || s.mark ? ': ' + (totalMark(s.self_mark, s.mark) || s.mark) : ''); }
      else if (s) { status = 'handed-in'; chip = (handedInLate(h, s) ? 'Handed in late, ' : 'Handed in ') + formatDate(s.submitted_at); }
      else if (h.due_date) {
        var n = daysUntil(h.due_date);
        status = n < 0 ? 'overdue' : n <= 3 ? 'soon' : 'due';
        chip = StudentViews.dueText(h);
      } else { status = 'due'; chip = 'No due date'; }

      var html = '<details class="hw-card is-' + status + '" id="hw-' + esc(h.id) + '" data-id="' + esc(h.id) + '" data-keep="hwc-' + esc(h.id) + '"' + (open ? ' open' : '') + '>' +
        sum(esc(h.title), esc(subjectName(h.subject)) + (h.due_date ? ' &middot; due ' + esc(formatDate(h.due_date)) : ''), newComments(me.id, h.id) + '<span class="chip-status">' + esc(chip) + '</span>');
      if (h.instructions) html += '<p class="hw-instructions">' + esc(h.instructions) + '</p>';
      if (h.attachment_path) html += '<p>' + fileButton(h.attachment_path, h.attachment_name, 'Download ' + (h.attachment_name || 'worksheet')) + '</p>';
      var selfMarking = !!h.self_mark_questions;
      if (selfMarking) html += StudentViews.selfMarkBox(h, s);
      if (s && s.marked_at) {
        var rows = selfMarking
          ? '<div class="hw-scores">' +
              (s.self_mark ? '<p><span>Your marking</span><strong>' + esc(s.self_mark) + '</strong></p>' : '') +
              (s.mark ? '<p><span>Tutor\'s marking</span><strong>' + esc(s.mark) + '</strong></p>' : '') +
              (totalMark(s.self_mark, s.mark) ? '<p class="hw-total"><span>Total</span><strong>' + esc(totalMark(s.self_mark, s.mark)) + '</strong></p>' : '') +
            '</div>'
          : '<p class="hw-mark">' + esc(s.mark || 'Marked') + '</p>';
        html += '<div class="hw-feedback">' + rows + (s.feedback ? '<p>' + multiline(s.feedback) + '</p>' : '') + '</div>';
      }
      if (s) {
        var canRemove = !s.marked_at && (s.files || []).length > 1;
        html += '<div class="hw-files"><p class="portal-small portal-muted">Your hand-in</p>' +
          (s.files || []).map(function (f) {
            return '<span class="file-row">' + fileButton(f.path, f.name) +
              (canRemove ? '<button type="button" class="text-button file-remove" data-path="' + esc(f.path) + '">Remove</button>' : '') + '</span>';
          }).join('') +
          (s.self_mark && !s.marked_at ? '<p class="portal-small">Your self-mark: <strong>' + esc(s.self_mark) + '</strong></p>' : '') +
          (s.note ? '<p class="portal-small">' + esc(s.note) + '</p>' : '') + '</div>';
      }
      if (!s || !s.marked_at) {
        var id = esc(h.id);
        html += '<form class="form hw-upload" novalidate>' +
          '<div class="field"><label for="up-' + id + '">' + (s ? 'Add more files' : 'Hand in your work') + ' <span class="optional">' + (s ? 'Optional, ' : '') + 'PDF or photos</span></label>' +
          '<input id="up-' + id + '" type="file" accept=".pdf,image/*" multiple' + (s ? '' : ' required') + '></div>' +
          (selfMarking && (h.answers_when !== 'after' || s)
            ? '<div class="field"><label for="self-' + id + '">Your score for ' + esc(h.self_mark_questions) + ' <span class="optional">e.g. 7/10</span></label>' +
              '<input id="self-' + id + '" class="self-mark-input" data-keep="self-' + id + '" value="' + esc((s && s.self_mark) || '') + '" inputmode="text" autocomplete="off"></div>'
            : '') +
          '<div class="field"><label for="note-' + id + '">Note for your tutor <span class="optional">Optional</span></label>' +
          '<textarea id="note-' + id + '" rows="2" data-keep="note-' + id + '">' + esc((s && s.note) || '') + '</textarea></div>' +
          '<button class="btn btn-small" type="submit">' + (s ? 'Save changes' : 'Hand in') + '</button>' +
          '<p class="form-status" role="status" aria-live="polite"></p></form>';
      }
      html += commentsBlock(me.id, h.id, 'Comments with your tutor');
      return html + '</details>';
    },

    // Which questions to mark yourself, and the answers once the tutor allows them.
    selfMarkBox: function (h, s) {
      var a = D.answers[h.id];
      var html = '<div class="self-mark-box"><p><strong>Mark ' + esc(h.self_mark_questions) + ' yourself</strong>, in a different colour pen, then add your score when you hand in. Your tutor marks the rest.</p>';
      if (a && (a.answers || a.file_path)) {
        html += (a.answers ? '<div class="self-mark-answers"><p class="portal-small portal-muted">Answers</p><p>' + multiline(a.answers) + '</p></div>' : '') +
          (a.file_path ? '<p>' + fileButton(a.file_path, a.file_name, 'Answers: ' + (a.file_name || 'download')) + '</p>' : '');
      } else if (h.answers_when === 'after' && !s) {
        html += '<p class="portal-small portal-muted">The answers appear here once you\'ve handed in.</p>';
      } else if (!a) {
        html += '<p class="portal-small portal-muted">The answers are on the last page of the sheet.</p>';
      }
      return html + '</div>';
    },

    messages: function (root) {
      var tutor = teamNames(me, ' and ', true);
      root.innerHTML = '<div class="convo window"><div class="window-bar"><span class="window-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="window-title">' +
        (tutor ? 'Messages with ' + esc(tutor) : 'Messages with your tutor') + '</span></div>' +
        Threads.html(me.id, null) + '</div>' +
        '<p class="portal-muted portal-small">Ask questions about your work, send a photo of something you\'re stuck on, or tell your tutor about a test coming up. Your tutor gets an email when you send a message.</p>';
      Threads.scrollDown(root);
      Threads.markRead(me.id);
    },

    payments: function (root) { root.innerHTML = Pay.studentHtml(); },

    papers: function (root) { root.innerHTML = Papers.box(me.id); },

    resources: function (root) { Library.render(root, false); },

    settings: function (root) {
      root.innerHTML = settingsHtml([
        ['email_new_homework', 'New homework is set', 'With the due date and anything to mark yourself'],
        ['email_reminders', 'A due date is getting close', '7 days, 3 days and 1 day before, and the day after if it\'s missing'],
        ['email_marked', 'My work is marked', 'With your mark'],
        ['email_messages', 'My tutor sends me a message', 'Including comments on your homework'],
      ]);
    },
  };


  // ---- The resources library: folders, a path at the top, and search (shared by students and tutors) ----
  // A file's folder is a path like 'A level/Pure/Integration'. A folder exists while something is in it
  // (tutors can also make an empty one for this visit, to share files into).
  var Library = (function () {
    var path = '', q = '', made = {};
    var sorter = new Intl.Collator('en-GB', { numeric: true, sensitivity: 'base' });
    function clean(f) {
      return String(f || '').split('/').map(function (x) { return x.trim().replace(/\s+/g, ' '); }).filter(Boolean).join('/').slice(0, 200);
    }
    function parentOf(p) { return p.indexOf('/') < 0 ? '' : p.slice(0, p.lastIndexOf('/')); }
    function leaf(p) { return p.slice(p.lastIndexOf('/') + 1); }
    function inside(f, p) { return f === p || f.indexOf(p + '/') === 0; }
    function folders() {
      var set = {};
      D.resources.map(function (r) { return r.folder; }).concat(Object.keys(made)).forEach(function (f) {
        f = clean(f);
        while (f) { set[f] = true; f = parentOf(f); }
      });
      return Object.keys(set).sort(sorter.compare);
    }
    function count(p) { return D.resources.filter(function (r) { return inside(clean(r.folder), p); }).length; }
    function byTitle(a, b) { return sorter.compare(a.title, b.title); }
    function words() { return q.toLowerCase().split(/\s+/).filter(Boolean); }
    function matches(r, w) {
      var hay = [r.title, r.description, r.file_name, r.folder, subjectName(r.subject)].join(' ').toLowerCase();
      return w.every(function (x) { return hay.indexOf(x) >= 0; });
    }
    function plural(n, one) { return n + ' ' + one + (n === 1 ? '' : 's'); }

    function card(r, forStaff, showFolder) {
      var f = clean(r.folder);
      return '<article class="res-card" data-id="' + esc(r.id) + '"><div><h3>' + esc(r.title) + '</h3>' +
        (r.description ? '<p>' + esc(r.description) + '</p>' : '') +
        '<p class="portal-muted portal-small">' + esc(subjectName(r.subject)) +
        (forStaff && r.student_id ? ' &middot; only ' + esc(nameOf(r.student_id)) : '') +
        ' &middot; ' + esc(formatDate(r.created_at, true)) + '</p>' +
        (showFolder ? '<p><button type="button" class="lib-chip" data-lib-go="' + esc(f) + '">' + esc(f ? f.split('/').join(' / ') : 'Top level') + '</button></p>' : '') + '</div>' +
        '<div class="res-actions">' + (r.file_path ? fileButton(r.file_path, r.file_name, 'Download') : '') +
        (forStaff ? '<button type="button" class="text-button" data-lib-move>Move</button><button type="button" class="text-button res-delete">Remove</button>' : '') +
        '</div></article>';
    }

    function body(forStaff) {
      var w = words();
      if (w.length) {
        var hits = D.resources.filter(function (r) { return matches(r, w); }).sort(byTitle);
        var fhits = folders().filter(function (f) { return w.every(function (x) { return leaf(f).toLowerCase().indexOf(x) >= 0; }); });
        return '<p class="portal-muted portal-small lib-count">' + plural(hits.length, 'file') + (fhits.length ? ' and ' + plural(fhits.length, 'folder') : '') + ' found</p>' +
          (fhits.length ? '<div class="lib-folders">' + fhits.map(function (f) { return folderTile(f, true); }).join('') + '</div>' : '') +
          (hits.length ? '<div class="stack">' + hits.map(function (r) { return card(r, forStaff, true); }).join('') + '</div>'
            : fhits.length ? '' : '<p class="empty">Nothing matches &ldquo;' + esc(q) + '&rdquo;. Try fewer words.</p>');
      }
      var subs = folders().filter(function (f) { return parentOf(f) === path; });
      var here = D.resources.filter(function (r) { return clean(r.folder) === path; }).sort(byTitle);
      var crumbs = '<nav class="lib-crumbs" aria-label="Folders"><button type="button" data-lib-go=""' + (path ? '' : ' aria-current="page"') + '>All resources</button>' +
        (path ? path.split('/').map(function (part, i, all) {
          var to = all.slice(0, i + 1).join('/');
          return '<span aria-hidden="true">/</span><button type="button" data-lib-go="' + esc(to) + '"' + (i === all.length - 1 ? ' aria-current="page"' : '') + '>' + esc(part) + '</button>';
        }).join('') : '') +
        (forStaff && path && count(path) ? '<button type="button" class="text-button lib-rename" data-lib-rename>Rename this folder</button>' : '') + '</nav>';
      if (!D.resources.length && !subs.length) return crumbs + '<p class="empty">' + (forStaff ? 'Nothing shared yet. Use &ldquo;Share a file&rdquo; above.' : 'Nothing shared yet. Slides and notes from your lessons will appear here.') + '</p>';
      return crumbs +
        (subs.length ? '<div class="lib-folders">' + subs.map(function (f) { return folderTile(f, false); }).join('') + '</div>' : '') +
        (here.length ? '<div class="stack">' + here.map(function (r) { return card(r, forStaff, false); }).join('') + '</div>'
          : subs.length ? '' : '<p class="empty">' + (forStaff ? 'This folder is empty. Share a file and it goes in here.' : 'Nothing in this folder yet.') + '</p>');
    }
    function folderTile(f, full) {
      var n = count(f);
      return '<button type="button" class="lib-folder" data-lib-go="' + esc(f) + '"><span class="lib-icon" aria-hidden="true"></span>' +
        '<span class="lib-name">' + esc(full ? f.split('/').join(' / ') : leaf(f)) + '</span><span class="portal-muted portal-small">' + (n ? plural(n, 'file') : 'Empty') + '</span></button>';
    }

    function render(root, forStaff) {
      if (path && folders().indexOf(path) < 0) path = '';
      root.innerHTML = '<div class="lib"' + (forStaff ? ' data-staff' : '') + '><div class="lib-bar">' +
        '<input type="search" class="lib-search" placeholder="Search by title, topic or folder" aria-label="Search resources" value="' + esc(q) + '" autocomplete="off">' +
        (forStaff ? '<button type="button" class="btn btn-ghost btn-small btn-cant" data-lib-new>New folder</button>' : '') +
        '</div><div class="lib-body">' + body(forStaff) + '</div></div>';
      if (forStaff) $('res-folder').value = path;
    }
    function redraw(lib) { var staffView = lib.hasAttribute('data-staff'); render(lib.parentNode, staffView); }

    document.addEventListener('input', function (e) {
      if (!e.target.classList.contains('lib-search') || e.target.classList.contains('bank-search')) return;
      var lib = e.target.closest('.lib');
      q = e.target.value;
      lib.querySelector('.lib-body').innerHTML = body(lib.hasAttribute('data-staff'));
    });
    document.addEventListener('click', function (e) {
      var lib = e.target.closest('.lib');
      if (!lib || lib.hasAttribute('data-bank')) return;
      var go = e.target.closest('[data-lib-go]');
      if (go) { path = clean(go.dataset.libGo); q = ''; redraw(lib); lib = document.querySelector('.lib'); if (lib) lib.scrollIntoView({ block: 'nearest' }); return; }
      if (e.target.closest('[data-lib-new]')) {
        var name = clean((prompt('Name of the new folder' + (path ? ' (inside ' + leaf(path) + ')' : '') + ':') || '').replace(/\//g, ' '));
        if (!name) return;
        path = clean(path ? path + '/' + name : name); made[path] = true; q = '';
        redraw(lib);
        var share = $('res-share'); if (share) share.open = true;
        return;
      }
      if (e.target.closest('[data-lib-rename]')) {
        var to = clean((prompt('New name for "' + leaf(path) + '":', leaf(path)) || '').replace(/\//g, ' '));
        if (!to || to === leaf(path)) return;
        var from = path, np = clean(parentOf(from) ? parentOf(from) + '/' + to : to);
        var jobs = D.resources.filter(function (r) { return inside(clean(r.folder), from); }).map(function (r) {
          return client.from('resources').update({ folder: np + clean(r.folder).slice(from.length) }).eq('id', r.id).then(check);
        });
        Promise.all(jobs).then(function () { path = np; return refresh(); }).catch(function (err) { alert(friendly(err)); });
        return;
      }
      var mv = e.target.closest('[data-lib-move]');
      if (mv) {
        var cardEl = mv.closest('.res-card'), r = by(D.resources, 'id', cardEl.dataset.id)[0];
        var old = lib.querySelector('.lib-move'); if (old) old.remove();
        cardEl.insertAdjacentHTML('afterend', '<form class="lib-move" data-id="' + esc(r.id) + '"><label>Move &ldquo;' + esc(r.title) + '&rdquo; to' +
          '<input name="folder" list="res-folders" value="' + esc(clean(r.folder)) + '" placeholder="Top level" autocomplete="off"></label>' +
          '<button class="btn btn-small" type="submit">Move</button><button type="button" class="text-button" data-lib-cancel>Cancel</button></form>');
        cardEl.nextElementSibling.querySelector('input').focus();
        return;
      }
      if (e.target.closest('[data-lib-cancel]')) e.target.closest('.lib-move').remove();
    });
    document.addEventListener('submit', function (e) {
      var f = e.target;
      if (!f.classList.contains('lib-move')) return;
      e.preventDefault();
      var to = clean(f.folder.value);
      f.querySelector('button[type="submit"]').disabled = true;
      client.from('resources').update({ folder: to }).eq('id', f.dataset.id).then(check).then(refresh)
        .catch(function (err) { f.querySelector('button[type="submit"]').disabled = false; alert(friendly(err)); });
    });
    return { render: render, folders: folders, clean: clean, open: function (p) { path = clean(p); q = ''; } };
  })();

  // ---- The tutor library: every lesson's slides, homework and plan, for tutors only ----
  // Each lesson has its own folder. Ticking a student shares that file with them: it adds a row to their
  // resources that points at the library file, and unticking takes the row away. The file itself never moves.
  // The database enforces the rules (portal-setup/tutor-library.sql): lesson plans can't be shared, and a
  // lesson has to be checked by an admin before other tutors can share it.
  var Bank = (function () {
    var view = 'library', path = '', q = '', open = null, note = null;
    var KIND = { slides: 'Slides', homework: 'Homework', plan: 'Lesson plan', guide: 'Tutor guide', other: 'File' };
    var sorter = new Intl.Collator('en-GB', { numeric: true, sensitivity: 'base' });
    function rows() { return (bank || []).filter(function (r) { return areaOfFolder(r.folder) === area; }); }
    function leaf(p) { return p.slice(p.lastIndexOf('/') + 1); }
    function parentOf(p) { return p.indexOf('/') < 0 ? '' : p.slice(0, p.lastIndexOf('/')); }
    function inside(f, p) { return !p || f === p || f.indexOf(p + '/') === 0; }
    function shareable(f) { return f.kind !== 'plan' && f.kind !== 'guide'; }
    function mayShare(files) { return me.role === 'admin' || files.every(function (f) { return f.checked || f.created_by === me.id; }); }
    function isWork(f) { return f.kind === 'homework' || f.kind === 'other'; }
    function mayEdit(f) { return me.role === 'admin' || f.created_by === me.id; }

    // What a file is called next to others: 'Homework', or its title when a lesson has two of them
    function label(f, files) {
      return files.length > 1 ? (f.kind === 'other' || by(files, 'kind', f.kind).length > 1 ? f.title : KIND[f.kind]) : (f.kind === 'other' ? 'Open' : KIND[f.kind]);
    }
    // Folders, and which of them are lessons (they hold a plan, or slides and homework, and no folders)
    function tree() {
      var all = {}, files = {};
      rows().forEach(function (r) {
        (files[r.folder] = files[r.folder] || []).push(r);
        for (var f = r.folder; f; f = parentOf(f)) all[f] = true;
      });
      var list = Object.keys(all), parents = {};
      list.forEach(function (f) { parents[parentOf(f)] = true; });
      return {
        list: list, files: files,
        lesson: function (f) { return !!f && !parents[f] && isLesson(files[f] || []); },
      };
    }
    function isLesson(files) {
      var has = function (k) { return by(files, 'kind', k).length > 0; };
      return has('plan') || (has('slides') && has('homework'));
    }
    function byPlace(t) {
      var pos = function (f) { return Math.min.apply(null, (t.files[f] || [{ position: 0 }]).map(function (r) { return r.position; })); };
      return function (a, b) { return pos(a) - pos(b) || sorter.compare(leaf(a), leaf(b)); };
    }
    function sharesOf(files) {
      var ids = files.map(function (f) { return f.id; });
      return D.resources.filter(function (r) { return r.library_id && ids.indexOf(r.library_id) >= 0; });
    }
    function sharedLine(files) {
      var who = {};
      sharesOf(files).forEach(function (r) {
        var f = by(files, 'id', r.library_id)[0];
        (who[r.student_id] = who[r.student_id] || []).push(KIND[f.kind].toLowerCase());
      });
      var names = Object.keys(who).map(function (id) { return firstName(nameOf(id)) + ' (' + who[id].sort().reverse().join(', ') + ')'; });
      return names.length ? 'Shared with ' + names.sort(sorter.compare).join(', ') : '';
    }

    function studentRow(p, files) {
      return '<tr><th scope="row">' + esc(p.full_name || p.email) + '</th>' + files.map(function (f) {
        var on = D.resources.some(function (r) { return r.library_id === f.id && r.student_id === p.id; });
        return '<td><input type="checkbox" data-bank-share="' + esc(f.id) + '" data-student="' + esc(p.id) + '" aria-label="' +
          esc('Share ' + f.title + ' with ' + (p.full_name || p.email)) + '"' + (on ? ' checked' : '') + '></td>';
      }).join('') + '</tr>';
    }
    function grid(list, files) {
      return '<div class="bank-scroll"><table class="bank-table"><thead><tr><th scope="col">Student</th>' + files.map(function (f) {
        return '<th scope="col">' + esc(files.length > 1 ? label(f, files) : 'Share') + '</th>'; }).join('') + '</tr></thead><tbody>' +
        list.map(function (p) { return studentRow(p, files); }).join('') + '</tbody></table></div>';
    }
    function panel(key, files) {
      var share = files.filter(shareable), all = students().filter(takesArea);
      var mine = all.filter(function (p) { return isMine(p) || !p.tutor_id; }), others = all.filter(function (p) { return mine.indexOf(p) < 0; });
      var checked = files.every(function (f) { return f.checked; });
      var html = '<div class="bank-panel">';
      if (share.length && me.role === 'admin') html += '<label class="toggle"><input type="checkbox" data-bank-check' + (checked ? ' checked' : '') + '><span><strong>Checked and ready for students</strong>' +
        '<span class="portal-muted portal-small">Until this is ticked, only you can share it.</span></span></label>';
      if (!share.length) html += '<p class="portal-muted">This is for tutors only, so it can\'t be shared with a student.</p>';
      else if (!mayShare(share)) html += '<p class="portal-muted">You can teach from this now. It can be shared with students once an admin has checked it.</p>';
      else if (!all.length) html += '<p class="portal-muted">No students yet.</p>';
      else html += '<p class="portal-muted portal-small">Tick what each student should see. It\'s in their Resources straight away. Untick to take it back.' +
        (files.some(function (f) { return f.kind === 'plan'; }) ? ' Lesson plans are never shared.' : '') + '</p>' +
        (mine.length ? grid(mine, share) : '') +
        (others.length ? '<details class="bank-others" data-keep="bank-others"' + (mine.length ? '' : ' open') + '><summary>Other tutors\' students</summary>' + grid(others, share) + '</details>' : '');
      var work = files.filter(function (f) { return f.file_path && isWork(f) && mayShare([f]); });
      if (work.length) html += '<div class="bank-set">' + work.map(function (f) {
        return '<button type="button" class="btn btn-small" data-bank-set="' + esc(f.id) + '">Set ' + (work.length > 1 ? esc(label(f, files)) : 'this') + ' as homework</button>'; }).join('') +
        '<p class="portal-muted portal-small">Opens the homework form with the file added. Add a due date and they get a notification, an email and reminders.</p></div>';
      var edit = files.filter(mayEdit);
      if (edit.length) html += '<details class="bank-others" data-keep="bank-remove"><summary>Remove from the library</summary><p class="portal-muted portal-small">This deletes the file and takes it away from every student it was shared with.</p><div class="bank-remove">' +
        edit.map(function (f) { return '<button type="button" class="text-button" data-bank-remove="' + esc(f.id) + '">Remove: ' + esc(files.length > 1 ? label(f, files) : 'this file') + '</button>'; }).join('') + '</div></details>';
      return html + '<p class="form-status' + (note && note.key === key ? ' is-' + note.kind : '') + '" role="status" aria-live="polite">' + (note && note.key === key ? esc(note.text) : '') + '</p></div>';
    }
    // One row: a whole lesson (key is its folder) or a single file (key is its id)
    function row(key, title, files, where) {
      var on = open === key, line = sharedLine(files), share = files.filter(shareable);
      files = files.slice().sort(function (a, b) { return Object.keys(KIND).indexOf(a.kind) - Object.keys(KIND).indexOf(b.kind) || sorter.compare(a.title, b.title); });
      return '<article class="bank-row' + (on ? ' is-open' : '') + '" data-bank-key="' + esc(key) + '"><div class="bank-top"><div class="bank-name"><h3>' + esc(title) + '</h3>' +
        (where ? '<p class="portal-muted portal-small">' + esc(where) + '</p>' : '') +
        (share.length && !share.every(function (f) { return f.checked; }) ? '<p class="portal-muted portal-small">Not checked yet</p>' : '') +
        (line ? '<p class="bank-shared portal-small">' + esc(line) + '</p>' : '') + '</div><div class="bank-files">' +
        files.map(function (f) { return f.file_path ? '<button type="button" class="file-link" data-bank-open="' + esc(f.file_path) + '" aria-label="' + esc('Open ' + f.title) + '"><span>' + esc(label(f, files)) + '</span></button>' : ''; }).join('') +
        '<button type="button" class="btn btn-ghost btn-small btn-cant" data-bank-panel aria-expanded="' + on + '">' + (on ? 'Close' : share.length ? 'Share' : 'More') + '</button></div></div>' +
        (on ? panel(key, files) : '') + '</article>';
    }
    function tile(f, t) {
      var lessons = t.list.filter(function (x) { return inside(x, f) && t.lesson(x); }).length;
      var n = rows().filter(function (r) { return inside(r.folder, f); }).length;
      return '<button type="button" class="lib-folder" data-bank-go="' + esc(f) + '"><span class="lib-icon" aria-hidden="true"></span><span class="lib-name">' + esc(leaf(f)) +
        '</span><span class="portal-muted portal-small">' + (lessons ? plural(lessons, 'lesson') : plural(n, 'file')) + '</span></button>';
    }

    function body() {
      if (!bank) return '<p class="empty">The library couldn\'t be loaded. Refresh the page to try again.</p>';
      if (!rows().length) return '<p class="empty">Nothing in the library yet. Add a file below.</p>';
      var t = tree(), w = q.toLowerCase().split(/\s+/).filter(Boolean);
      var words = function (s) { s = s.toLowerCase(); return w.every(function (x) { return s.indexOf(x) >= 0; }); };
      if (w.length) {
        var L = t.list.filter(function (f) { return t.lesson(f) && words(leaf(f) + ' ' + f + ' ' + t.files[f].map(function (r) { return r.title; }).join(' ')); }).sort(byPlace(t));
        // A lesson code such as P4 finds P4 itself first, before P40 to P49
        if (w.length === 1) L.sort(function (a, b) { return (leaf(b).toLowerCase().split(' ')[0] === w[0]) - (leaf(a).toLowerCase().split(' ')[0] === w[0]); });
        var loose = rows().filter(function (r) { return !t.lesson(r.folder) && words(r.title + ' ' + r.folder); });
        var found = L.length + loose.length;
        return '<p class="portal-muted portal-small lib-count">' + (found ? plural(found, 'result') : 'Nothing matches “' + esc(q) + '”. Try fewer words.') + '</p>' +
          L.slice(0, 60).map(function (f) { return row(f, leaf(f), t.files[f], parentOf(f).split('/').join(' / ')); }).join('') +
          loose.slice(0, 60).map(function (r) { return row(r.id, r.title, [r], r.folder.split('/').join(' / ')); }).join('') +
          (found > 60 ? '<p class="portal-muted portal-small">Showing the first 60. Add another word to narrow it down.</p>' : '');
      }
      var crumbs = '<nav class="lib-crumbs" aria-label="Folders"><button type="button" data-bank-go=""' + (path ? '' : ' aria-current="page"') + '>Tutor library</button>' +
        (path ? path.split('/').map(function (part, i, all) {
          return '<span aria-hidden="true">/</span><button type="button" data-bank-go="' + esc(all.slice(0, i + 1).join('/')) + '"' + (i === all.length - 1 ? ' aria-current="page"' : '') + '>' + esc(part) + '</button>'; }).join('') : '') + '</nav>';
      var kids = t.list.filter(function (f) { return parentOf(f) === path; }).sort(byPlace(t));
      var here = t.lesson(path) ? [] : (t.files[path] || []).slice().sort(function (a, b) { return a.position - b.position || sorter.compare(a.title, b.title); });
      var subs = kids.filter(function (f) { return !t.lesson(f); }).sort(function (a, b) { return sorter.compare(a, b); }), last = '';
      return crumbs + (subs.length ? '<div class="lib-folders">' + subs.map(function (f) { return tile(f, t); }).join('') + '</div>' : '') +
        here.map(function (r) { return row(r.id, r.title, [r]); }).join('') +
        kids.filter(t.lesson).map(function (f) {
          var s = t.files[f][0].section, head = s && s !== last ? '<h2 class="bank-section">' + esc(s) + '</h2>' : '';
          last = s || last;
          return head + row(f, leaf(f), t.files[f]);
        }).join('') + (t.lesson(path) ? row(path, leaf(path), t.files[path]) : '');
    }
    function render(root) {
      var t = tree();
      if (path && t.list.indexOf(path) < 0) path = '';
      root.innerHTML = '<div class="lib" data-bank><div class="lib-bar"><input type="search" class="lib-search bank-search" placeholder="Search by lesson, topic or code (P45)" aria-label="Search the tutor library" value="' + esc(q) + '" autocomplete="off"></div><div class="lib-body">' + body() + '</div></div>';
      $('bank-folders').innerHTML = t.list.sort(sorter.compare).map(function (f) { return '<option value="' + esc(f) + '">'; }).join('');
      if (!$('bank-add').open) $('bank-folder').value = t.lesson(path) ? parentOf(path) : path;
    }
    function draw() { keepState($('staff-library'), function () { render($('staff-library')); }); }
    function say2(key, text, kind) { note = { key: key, text: text, kind: kind }; }
    function filesFor(key) { return rows().filter(function (r) { return r.id === key || r.folder === key; }); }
    function reloadBank() { bank = null; return refresh(); }

    // 'GCSE/GCSE Physics/P1 Energy' is physics. Anything that doesn't name a science is maths. Only the course part of
    // the path counts, so a maths lesson called "Physics problems" is still maths.
    function folderSubject(folder) {
      var course = (folder || '').split('/').slice(0, 2).join(' ').toLowerCase();
      var s = by(SUBJECTS, 'area', 'science').filter(function (x) { return course.indexOf(x.name.toLowerCase()) >= 0; })[0];
      return s ? s.id : 'maths';
    }

    function share(box) {
      var key = box.closest('.bank-row').dataset.bankKey, f = by(rows(), 'id', box.dataset.bankShare)[0], p = profileOf(box.dataset.student);
      var name = firstName(p.full_name || p.email), what = f.kind === 'other' || by(filesFor(key), 'kind', f.kind).length > 1 ? f.title : KIND[f.kind];
      box.disabled = true;
      // Students see files for their subjects. If the lesson's subject isn't on their card, they still get it as "All subjects".
      var subject = folderSubject(f.folder);
      (box.checked
        ? client.from('resources').insert({ library_id: f.id, student_id: p.id, title: f.title, folder: 'Lessons' + (f.folder ? '/' + leaf(f.folder) : ''), subject: (p.subjects || []).indexOf(subject) >= 0 ? subject : 'all' })
        : client.from('resources').delete().eq('library_id', f.id).eq('student_id', p.id)
      ).then(check).then(function () {
        say2(key, box.checked ? what + ' shared with ' + name + '.' : what + ' taken back from ' + name + '.', 'success');
        return refresh();
      }).catch(function (e) { box.checked = !box.checked; box.disabled = false; say2(key, friendly(e), 'error'); draw(); });
    }

    function look(b, file) {
      // The new tab has to open during the click, or browsers block it
      var win = window.open('', '_blank');
      client.storage.from(BUCKET).createSignedUrl(file, 3600).then(function (res) {
        if (res.error) { if (win) win.close(); return alertInline(b, friendly(res.error)); }
        if (win) { win.opener = null; win.location.href = res.data.signedUrl; } else location.href = res.data.signedUrl;
      });
    }

    document.addEventListener('input', function (e) {
      if (!e.target.classList.contains('bank-search')) return;
      q = e.target.value; open = null; note = null;
      e.target.closest('.lib').querySelector('.lib-body').innerHTML = body();
    });
    document.addEventListener('change', function (e) {
      if (e.target.dataset.bankShare) return share(e.target);
      if (e.target.hasAttribute('data-bank-check')) {
        var key = e.target.closest('.bank-row').dataset.bankKey, on = e.target.checked;
        e.target.disabled = true;
        client.from('library').update({ checked: on }).in('id', filesFor(key).map(function (f) { return f.id; })).then(check)
          .then(function () { say2(key, on ? 'Marked as checked. Any tutor can share it now.' : 'Marked as not checked.', 'success'); return reloadBank(); })
          .catch(function (er) { say2(key, friendly(er), 'error'); draw(); });
      }
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('[data-bank]')) return;
      var b;
      if ((b = e.target.closest('[data-bank-go]'))) { path = b.dataset.bankGo; q = ''; open = null; note = null; render($('staff-library')); $('res-views').scrollIntoView({ block: 'nearest' }); return; }
      if ((b = e.target.closest('[data-bank-panel]'))) {
        var key = b.closest('.bank-row').dataset.bankKey;
        open = open === key ? null : key; note = null; render($('staff-library'));
        var again = Array.prototype.filter.call(document.querySelectorAll('#staff-library .bank-row'), function (x) { return x.dataset.bankKey === key; })[0];
        if (again) again.querySelector('[data-bank-panel]').focus();
        return;
      }
      if ((b = e.target.closest('[data-bank-open]'))) return look(b, b.dataset.bankOpen);
      if ((b = e.target.closest('[data-bank-set]'))) {
        // Anyone you've shared this lesson with in the last day is added for you. Earlier ones aren't: they may have done it already.
        var files = filesFor(b.closest('.bank-row').dataset.bankKey), day = Date.now() - 86400000, who = [];
        sharesOf(files).forEach(function (r) { if (r.student_id && new Date(r.created_at) > day && who.indexOf(r.student_id) < 0) who.push(r.student_id); });
        return HwFile.start(by(files, 'id', b.dataset.bankSet)[0], who);
      }
      if ((b = e.target.closest('[data-bank-remove]'))) {
        if (b.dataset.confirm !== 'yes') { b.dataset.confirm = 'yes'; b.textContent = 'Click again to remove'; return; }
        var f = by(rows(), 'id', b.dataset.bankRemove)[0];
        b.disabled = true;
        client.from('library').delete().eq('id', f.id).then(check).then(function () {
          if (f.file_path) client.storage.from(BUCKET).remove([f.file_path]);
          return reloadBank();
        }).catch(function (er) { b.disabled = false; alertInline(b, friendly(er)); });
      }
    });
    $('bank-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var form = e.target, title = $('bank-title').value.trim(), file = $('bank-file').files[0], folder = Library.clean($('bank-folder').value);
      if (!title || !file) return say(form, 'Add a title and choose a file.', 'error');
      busy(form, true); say(form, 'Uploading…');
      var id = null;
      client.from('library').insert({ title: title, kind: $('bank-kind').value, folder: folder, position: 9999 }).select().single().then(function (res) {
        id = check(res).id;
        return upload('library/' + id + '/' + safeFileName(file.name), file);
      }).then(function (p) {
        return client.from('library').update({ file_path: p, file_name: storedName(p, file.name) }).eq('id', id).then(check);
      }).then(function () {
        busy(form, false); form.reset(); path = folder; q = '';
        say(form, 'Added to the library.', 'success');
        return reloadBank();
      }).catch(function (err) {
        busy(form, false); say(form, friendly(err), 'error');
        if (id) client.from('library').delete().eq('id', id).then(function () {}); // no half-added files
      });
    });
    return { render: render, view: function () { return view; }, setView: function (v) { view = v; },
      // For setting homework from the library
      work: function () { return rows().filter(function (f) { return f.file_path && isWork(f) && mayShare([f]); }); },
      file: function (id) { return by(bank || [], 'id', id)[0]; },
      isWork: isWork, leaf: leaf, parentOf: parentOf, inside: inside, subjectOf: folderSubject, look: look, compare: sorter.compare };
  })();

  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form.classList.contains('hw-upload') || staff) return;
    e.preventDefault();
    var hwId = form.closest('.hw-card').dataset.id;
    var files = Array.prototype.slice.call(form.querySelector('input[type="file"]').files);
    var note = form.querySelector('textarea').value.trim();
    var selfInput = form.querySelector('.self-mark-input');
    var existing = submissionFor(hwId, me.id);
    if (!files.length && !existing) return say(form, 'Choose at least one file.', 'error');
    busy(form, true); say(form, files.length ? 'Uploading ' + plural(files.length, 'file') + '…' : 'Saving…');
    uploadAll('submissions/' + me.id + '/' + hwId + '/', files).then(function (uploaded) {
      // New files are added to what's already handed in, so photos of the marking can go up afterwards.
      var change = { files: (existing ? existing.files || [] : []).concat(uploaded), note: note };
      if (selfInput) change.self_mark = selfInput.value.trim() || null;
      return existing
        ? client.from('submissions').update(change).eq('id', existing.id).select().single()
        : client.from('submissions').insert(Object.assign({ homework_id: hwId }, change)).select().single();
    }).then(function (res) {
      check(res);
      form.reset();
      if (!existing) HwFilter.current = 'handed';
      return refresh();
    }).then(function () {
      var card = $('hw-' + hwId);
      if (card) { card.scrollIntoView({ block: 'start' }); say(card.querySelector('.hw-upload') || card, existing ? 'Saved.' : '', 'success'); }
    }).catch(function (err) {
      busy(form, false);
      say(form, friendly(err), 'error');
    });
  });
  document.addEventListener('click', function (e) {
    var b = e.target.closest('.file-remove');
    if (!b || staff) return;
    var hwId = b.closest('.hw-card').dataset.id;
    var s = submissionFor(hwId, me.id), path = b.dataset.path;
    b.disabled = true;
    client.from('submissions').update({ files: s.files.filter(function (f) { return f.path !== path; }) }).eq('id', s.id).select().single().then(function (res) {
      if (res.error) { b.disabled = false; return alertInline(b, friendly(res.error)); }
      client.storage.from(BUCKET).remove([path]);
      refresh();
    });
  });

  // ====================================================================================================
  // Tutors and admins
  // ====================================================================================================
  function setUpStaffForms() {
    $('bank-folder').placeholder = area === 'science' ? 'e.g. GCSE/GCSE Physics/Topic tests' : 'e.g. GCSE/GCSE Maths/Topic tests';
    var subjectOptions = areaSubjects().map(function (s) { return '<option value="' + s.id + '">' + esc(s.name) + '</option>'; }).join('');
    $('hw-subject').innerHTML = subjectOptions;
    HwFile.clear();
    $('res-subject').innerHTML = '<option value="all">All subjects</option>' + subjectOptions;
  }

  function markForm(h, s) {
    var sid = esc(s.id), total = totalMark(s.self_mark, s.mark);
    return '<form class="form mark-form" data-id="' + sid + '" novalidate>' +
      (h.self_mark_questions
        ? '<div class="field-row"><div class="field"><label for="selfmark-' + sid + '">Their self-mark <span class="optional">Check it, ' + esc(h.self_mark_questions) + '</span></label>' +
          '<input id="selfmark-' + sid + '" data-keep="selfmark-' + sid + '" value="' + esc(s.self_mark || '') + '" placeholder="Not given"></div>' +
          '<div class="field"><label for="mark-' + sid + '">Your mark <span class="optional">The rest</span></label>' +
          '<input id="mark-' + sid + '" data-keep="mark-' + sid + '" value="' + esc(s.mark || '') + '" placeholder="e.g. 9/10"></div></div>' +
          (total ? '<p class="portal-small">Total so far: <strong>' + esc(total) + '</strong></p>' : '')
        : '<div class="field-row"><div class="field"><label for="mark-' + sid + '">Mark</label>' +
          '<input id="mark-' + sid + '" data-keep="mark-' + sid + '" value="' + esc(s.mark || '') + '" placeholder="e.g. 18/20"></div></div>') +
      '<div class="field"><label for="fb-' + sid + '">Feedback</label>' +
      '<textarea id="fb-' + sid + '" data-keep="fb-' + sid + '" rows="3">' + esc(s.feedback || '') + '</textarea></div>' +
      '<button class="btn btn-small" type="submit">' + (s.marked_at ? 'Update mark' : 'Save mark and return') + '</button>' +
      '<p class="form-status" role="status" aria-live="polite"></p></form>';
  }

  function handInBlock(h, s) {
    return '<div class="hw-files">' + (s.files || []).map(function (f) { return fileButton(f.path, f.name); }).join('') +
      (s.self_mark ? '<p class="portal-small">Self-mark: <strong>' + esc(s.self_mark) + '</strong></p>' : '') +
      (s.note ? '<p class="portal-small">&ldquo;' + esc(s.note) + '&rdquo;</p>' : '') + '</div>';
  }

  function stateChip(h, s) {
    if (!s) {
      var n = h.due_date ? daysUntil(h.due_date) : 1;
      return n < 0 ? '<span class="chip-status is-overdue">Missing</span>' : '<span class="chip-status is-due">Not handed in</span>';
    }
    if (s.marked_at) return '<span class="chip-status is-marked">Marked</span>';
    return '<span class="chip-status is-handed-in">' + (handedInLate(h, s) ? 'Handed in late ' : 'Handed in ') + esc(formatDate(s.submitted_at)) + '</span>';
  }

  var StaffViews = {
    today: function (root) { root.innerHTML = Today.staff(); },

    homework: function () {
      StaffViews.homeworkForm();
      var one = function (h) {
        var who = by(D.assigned, 'homework_id', h.id);
        var subs = by(D.submissions, 'homework_id', h.id);
        var marked = subs.filter(function (s) { return s.marked_at; }).length;
        var ans = D.answers[h.id];
        var rows = who.map(function (a) {
          var s = submissionFor(h.id, a.student_id), chips = newComments(a.student_id, h.id) + stateChip(h, s);
          return '<details class="mark-row" data-keep="row-' + esc(h.id + '-' + a.student_id) + '"' + (who.length === 1 ? ' open' : '') + '>' + sum(esc(nameOf(a.student_id)), '', chips) +
            (s ? handInBlock(h, s) + markForm(h, s) : '') + commentsBlock(a.student_id, h.id) + '</details>';
        }).join('');
        var left = subs.length - marked;
        return '<details class="hw-card staff-hw" id="hw-' + esc(h.id) + '" data-id="' + esc(h.id) + '" data-keep="hw-' + esc(h.id) + '">' +
          sum(esc(h.title), esc(subjectName(h.subject)) + (h.due_date ? ' &middot; due ' + esc(formatDate(h.due_date)) : '') + ' &middot; ' + subs.length + ' of ' + who.length + ' handed in' + (marked ? ', ' + marked + ' marked' : ''),
            left ? '<span class="chip-status is-handed-in">' + left + ' to mark</span>' : '') +
          (h.instructions ? '<p class="hw-instructions">' + esc(h.instructions) + '</p>' : '') +
          (h.attachment_path ? '<p>' + fileButton(h.attachment_path, h.attachment_name, 'Worksheet: ' + (h.attachment_name || 'download')) + '</p>' : '') +
          (h.self_mark_questions
            ? '<div class="self-mark-box"><p><strong>Students mark ' + esc(h.self_mark_questions) + ' themselves.</strong> ' +
                (ans && (ans.answers || ans.file_path) ? (h.answers_when === 'after' ? 'Answers show once they hand in.' : 'Answers show straight away.') : 'Answers are on the sheet.') + '</p>' +
                (ans && ans.answers ? '<div class="self-mark-answers"><p>' + multiline(ans.answers) + '</p></div>' : '') +
                (ans && ans.file_path ? '<p>' + fileButton(ans.file_path, ans.file_name, 'Answers: ' + (ans.file_name || 'download')) + '</p>' : '') +
              '</div>'
            : '') +
          (rows || '<p class="empty">Not set for anyone.</p>') +
          '<div class="hw-manage"><form class="due-form" data-id="' + esc(h.id) + '" novalidate><label for="due-' + esc(h.id) + '">Due date</label>' +
            '<input type="date" id="due-' + esc(h.id) + '" value="' + esc(h.due_date || '') + '"><button type="submit" class="btn btn-small btn-ghost">Change</button><span class="form-status" role="status"></span></form>' +
          '<div class="danger-zone"><button type="button" class="text-button hw-delete">Delete this homework</button></div></div>' +
          '</details>';
      };
      // Finished: everyone's is marked, or it was due over four weeks ago and there's nothing left to mark
      var finished = function (h) {
        var who = by(D.assigned, 'homework_id', h.id), subs = by(D.submissions, 'homework_id', h.id);
        if (!who.length || subs.some(function (s) { return !s.marked_at; })) return false;
        return subs.length >= who.length || !!(h.due_date && daysUntil(h.due_date) < -28);
      };
      var current = D.homework.filter(function (h) { return !finished(h); }), old = D.homework.filter(finished);
      if (!D.homework.length) $('hw-new').open = true;
      $('staff-homework').innerHTML = !D.homework.length ? '<p class="empty">You haven\'t set any homework yet.</p>'
        : (current.map(one).join('') || '<p class="empty">Everything you\'ve set is finished and marked.</p>') +
          (old.length ? fold('hw-old', 'Finished homework', plural(old.length, 'piece') + ', all marked or long past the due date', '<div class="stack">' + old.map(one).join('') + '</div>') : '');
    },

    homeworkForm: function () { HwPick.render(); },

    // Everything handed in and waiting, oldest first, like a marking pile
    marking: function (root) {
      var waiting = toMark().sort(function (a, b) { return String(a.submitted_at).localeCompare(String(b.submitted_at)); });
      var recent = D.submissions.filter(function (s) { return s.marked_at && homeworkById(s.homework_id); })
        .sort(function (a, b) { return String(b.marked_at).localeCompare(String(a.marked_at)); }).slice(0, 10);
      var card = function (s) {
        var h = homeworkById(s.homework_id);
        return '<details class="hw-card mark-card" id="sub-' + esc(s.id) + '" data-keep="sub-' + esc(s.id) + '"' + (waiting.length === 1 && s === waiting[0] ? ' open' : '') + '>' +
          sum(esc(nameOf(s.student_id)) + ': ' + esc(h.title), esc(subjectName(h.subject)) + (h.due_date ? ' &middot; due ' + esc(formatDate(h.due_date)) : ''), newComments(s.student_id, h.id) + stateChip(h, s)) +
          handInBlock(h, s) + markForm(h, s) + commentsBlock(s.student_id, h.id) + '</details>';
      };
      root.innerHTML = '<div class="stack">' +
        (waiting.length ? waiting.map(card).join('') : '<p class="empty">Nothing to mark. When a student hands in, it appears here and you get an email.</p>') +
        '</div>' +
        (recent.length ? '<div class="folds">' + fold('recent-marked', 'Recently marked', 'To look back at, or change a mark', '<div class="stack">' + recent.map(card).join('') + '</div>') + '</div>' : '');
    },

    // Conversations down the side, the open one on the right
    inboxRows: function () {
      return students().map(function (p) {
        var msgs = Threads.messagesFor(p.id);
        return { p: p, last: msgs[msgs.length - 1], unread: unreadIn(p.id) };
      }).sort(function (a, b) {
        return String(b.last ? b.last.created_at : '').localeCompare(String(a.last ? a.last.created_at : '')) || String(a.p.full_name).localeCompare(String(b.p.full_name));
      });
    },
    inboxList: function (rows, open) {
      return rows.map(function (x) {
        return '<button type="button" class="inbox-item' + (x.p.id === open ? ' is-current' : '') + (x.unread ? ' is-unread' : '') + '" data-student="' + esc(x.p.id) + '">' +
          '<span class="inbox-name">' + esc(x.p.full_name || x.p.email) + (x.unread ? ' <span class="badge">' + x.unread + '</span>' : '') + '</span>' +
          '<span class="inbox-preview">' + (x.last ? esc((x.last.sender_id === me.id ? 'You: ' : '') + (x.last.body || 'Sent a file').slice(0, 70)) : 'No messages yet') + '</span>' +
          (x.last ? '<time>' + esc(formatWhen(x.last.created_at)) + '</time>' : '') + '</button>';
      }).join('');
    },
    // Live updates only redraw the list, so a half-written message (and any attached files) is left alone
    refreshInbox: function () {
      var nav = document.querySelector('#t-messages .inbox-list');
      if (nav) nav.innerHTML = StaffViews.inboxList(StaffViews.inboxRows(), Threads.open);
    },
    messages: function (root) {
      var rows = StaffViews.inboxRows();
      if (!rows.length) { root.innerHTML = '<p class="empty">No students yet.</p>'; return; }
      var open = Threads.open && rows.some(function (x) { return x.p.id === Threads.open; }) ? Threads.open : null;
      root.innerHTML = '<div class="inbox' + (open ? ' is-open' : '') + '">' +
        '<nav class="inbox-list" aria-label="Conversations">' + StaffViews.inboxList(rows, open) + '</nav>' +
        '<section class="inbox-thread">' + (open
          ? '<div class="inbox-thread-head"><button type="button" class="text-button inbox-back">All conversations</button><h2>' + esc(nameOf(open)) + '</h2></div>' + Threads.html(open, null)
          : '<p class="empty">Choose a student to see your messages with them.</p>') + '</section></div>';
      if (open) { Threads.scrollDown(root); if (unreadIn(open)) Threads.markRead(open); }
    },

    students: function () {
      if (!$('add-tutor').options.length) setUpAddStudent();
      // "My students" shows your own students (and anyone without a tutor yet), each folded up.
      // "Everyone" adds the other tutors' students and the tutor accounts.
      var all = D.profiles.filter(function (p) { return p.id !== me.id; });
      var mineOnly = StudentsView.whose === 'mine';
      var list = all.filter(function (p) { return p.role !== 'student' ? !mineOnly : takesArea(p) && (!mineOnly || isMine(p) || !p.tutor_id); });
      var hidden = students().filter(function (p) { return !takesArea(p) && (!mineOnly || isMine(p)); }).length;
      var rank = function (p) { return p.role !== 'student' ? 3 : !p.tutor_id ? 0 : isMine(p) ? 1 : 2; };
      list.sort(function (a, b) { return rank(a) - rank(b) || (a.full_name || a.email).localeCompare(b.full_name || b.email); });
      var myCount = all.filter(function (p) { return p.role === 'student' && takesArea(p) && isMine(p); }).length;
      var tutors = staffList();
      var head = '<div class="lessons-head"><p class="portal-muted portal-small">' + (mineOnly ? 'Your ' + AREAS[area].name.toLowerCase() + ' students. Tap a name to open it.' : 'Every ' + AREAS[area].name.toLowerCase() + ' student, and all tutors.') +
        (hidden ? ' ' + hidden + ' more in ' + AREAS[area === 'maths' ? 'science' : 'maths'].name + '.' : '') + '</p>' +
        '<div class="seg" role="tablist" aria-label="Whose students">' + [['mine', 'My students (' + myCount + ')'], ['all', 'Everyone']].map(function (t) {
          return '<button type="button" role="tab" data-stu-whose="' + t[0] + '" aria-selected="' + (StudentsView.whose === t[0]) + '">' + t[1] + '</button>'; }).join('') + '</div></div>';
      $('staff-students').innerHTML = head + (list.length ? list.map(function (p) {
        var id = esc(p.id);
        var subjects = SUBJECTS.map(function (s) {
          return '<label class="chip"><input type="checkbox" value="' + s.id + '"' + ((p.subjects || []).indexOf(s.id) !== -1 ? ' checked' : '') + '><span>' + esc(s.name) + '</span></label>';
        }).join('');
        var role = me.role === 'admin'
          ? '<div class="field"><label for="role-' + id + '">Role</label><select id="role-' + id + '" class="role-select">' +
            ['student', 'tutor', 'admin'].map(function (r) { return '<option value="' + r + '"' + (p.role === r ? ' selected' : '') + '>' + r.charAt(0).toUpperCase() + r.slice(1) + '</option>'; }).join('') +
            '</select></div>'
          : '';
        var isStudent = p.role === 'student';
        var assigned = by(D.assigned, 'student_id', p.id).map(function (a) { return homeworkById(a.homework_id); }).filter(Boolean);
        var missing = assigned.filter(function (h) { return !submissionFor(h.id, p.id) && h.due_date && daysUntil(h.due_date) < 0; }).length;
        var todo = assigned.filter(function (h) { return !submissionFor(h.id, p.id); }).length;
        var waiting = D.submissions.filter(function (s) { return s.student_id === p.id && !s.marked_at; }).length;
        var note = by(D.notes, 'student_id', p.id)[0];
        var bill = isStudent ? Pay.billingOf(p.id) : null;
        var payText = !isStudent ? '' : bill && bill.status === 'active' ? 'Paying by ' + (bill.method_type === 'bacs_debit' ? 'Direct Debit' : 'card') : 'Payments not set up';
        var sumLine = isStudent
          ? (!p.tutor_id ? '<strong class="intro-when">Needs a tutor</strong> ' : (p.tutor_id === me.id && teamOf(p).length === 1 ? '' : (teamOf(p).length > 1 ? 'Shared by ' : 'With ') + esc(teamNames(p)) + ' &middot; ')) +
            (p.tutor_id ? plural(todo, 'piece') + ' to do' + (missing ? ', ' + missing + ' missing' : '') + ', ' + waiting + ' to mark &middot; ' + esc(payText) : '')
          : esc(p.role.charAt(0).toUpperCase() + p.role.slice(1));
        var part = function (key, title, sub, body, open) { return fold(key + '-' + id, title, sub, '<div class="form">' + body + '</div>', open); };
        var names = '<div class="field-row"><div class="field"><label for="name-' + id + '">Name</label>' +
          '<input id="name-' + id + '" class="name-input" data-keep="name-' + id + '" value="' + esc(p.full_name) + '" placeholder="Full name"></div>' +
          '<div class="field"><label>Email</label><p class="portal-static">' + esc(p.email) + '</p></div></div>';
        var paying = bill && bill.status === 'active';
        return '<details class="student-card" data-keep="stu-' + id + '">' + sum(esc(p.full_name || p.email), sumLine, seenChip(p.id)) +
          '<form class="window student-form" data-id="' + id + '" novalidate><div class="form">' +
          (isStudent
            ? '<div class="field"><label for="notes-' + id + '">Tutor notes <span class="optional">Only tutors see these</span></label>' +
                '<textarea id="notes-' + id + '" class="tutor-notes" data-keep="notes-' + id + '" rows="3" placeholder="e.g. Exam board, target grade, what they find hard">' + esc(note ? note.notes : '') + '</textarea>' +
                (note ? '<p class="portal-muted portal-small">Last changed ' + esc(formatWhen(note.updated_at)) + (note.updated_by ? ' by ' + esc(nameOf(note.updated_by)) : '') + '</p>' : '') + '</div>' +
              part('sd', 'Details, subjects and tutor', p.tutor_id ? esc((p.subjects || []).map(subjectName).join(', ') || 'No subjects yet') : '<strong class="intro-when">Needs a tutor</strong>', names +
                '<fieldset class="field"><legend>Subjects</legend><div class="chips">' + subjects + '</div></fieldset>' +
                '<div class="field"><label for="tutor-' + id + '">Tutor</label><select id="tutor-' + id + '" class="tutor-select"><option value="">Not assigned yet</option>' +
                  tutors.map(function (t) { return '<option value="' + esc(t.id) + '"' + (p.tutor_id === t.id ? ' selected' : '') + '>' + esc(t.full_name || t.email) + '</option>'; }).join('') + '</select></div>' +
                (tutors.length > 1 ? '<fieldset class="field"><legend>Also taught by <span class="optional">Optional</span></legend><div class="chips also-tutors">' + tutors.map(function (t) {
                  return '<label class="chip"><input type="checkbox" value="' + esc(t.id) + '"' + ((p.also_tutors || []).indexOf(t.id) >= 0 && p.tutor_id !== t.id ? ' checked' : '') + '><span>' + esc(t.full_name || t.email) + '</span></label>'; }).join('') + '</div>' +
                  '<p class="portal-muted portal-small">Tick a tutor to share this student. You all get their messages and homework, and any of you can teach a lesson. Untick to take a tutor off.</p></fieldset>' : '') + role, !p.tutor_id) +
              part('sp', 'Parent, price and payments', esc([p.parent_name, p.hourly_rate_pence ? Pay.money(p.hourly_rate_pence) + ' an hour' : 'No price set', payText].filter(Boolean).join(', ')),
                '<div class="field-row"><div class="field"><label for="pname-' + id + '">Parent or guardian <span class="optional">Optional</span></label>' +
                  '<input id="pname-' + id + '" class="parent-name" data-keep="pname-' + id + '" value="' + esc(p.parent_name || '') + '" placeholder="Name"></div>' +
                '<div class="field"><label for="pemail-' + id + '">Their email</label>' +
                  '<input id="pemail-' + id + '" type="email" class="parent-email" data-keep="pemail-' + id + '" value="' + esc(p.parent_email || '') + '" placeholder="parent@example.com"></div></div>' +
                '<label class="toggle"><input type="checkbox" class="parent-updates"' + (p.parent_updates ? ' checked' : '') + '><span><strong>Email them updates</strong><span class="portal-muted portal-small">New homework, reminders and marks. Never messages.</span></span></label>' +
                '<div class="field-row"><div class="field"><label for="rate-' + id + '">Price per hour (£)</label>' +
                  '<input id="rate-' + id + '" class="rate-input" type="number" inputmode="decimal" min="0" max="1000" step="0.5" data-keep="rate-' + id + '" value="' + (p.hourly_rate_pence ? (p.hourly_rate_pence / 100) : '') + '" placeholder="25">' +
                  '<p class="portal-muted portal-small">£25 KS3 and GCSE, £27.50 GCSE Further Maths, £30 A level, £35 A level Further Maths, £32.50 intensive.</p></div>' +
                '<div class="field"><label>Payments</label><p class="portal-static">' + (paying ? '&#10003; ' + esc(bill.method_label) : 'Not set up yet') + '</p>' +
                  '<button type="button" class="text-button" data-pay-link="' + id + '">' + (paying ? 'Get a link to change it' : 'Get a set-up link for the parent') + '</button><div class="pay-link-box"></div></div></div>' +
                '<div class="field"><label for="free-' + id + '">Free lessons owed</label>' +
                  '<input id="free-' + id + '" class="rate-input free-input" type="number" inputmode="numeric" min="0" max="20" step="1" data-was="' + (p.free_lessons || 0) + '" value="' + (p.free_lessons || 0) + '">' +
                  '<p class="portal-muted portal-small">For recommending a friend, or to say sorry. The next lesson marked as happened uses one, and isn\'t charged.</p></div>')
            : names + (p.role === 'tutor' ? '<fieldset class="field"><legend>Teaches</legend><div class="chips teaches">' + subjects + '</div>' +
              '<p class="portal-muted portal-small">Decides whether they open Maths, Science, or can choose between them. With nothing ticked, it\'s Maths.</p></fieldset>' : '') + role) +
          '<div class="intro-actions"><button class="btn btn-small" type="submit">Save</button>' + (isStudent ? '<button type="button" class="btn btn-small btn-ghost btn-cant student-message" data-student="' + id + '">Message</button>' : '') + '</div>' +
          '<p class="form-status" role="status" aria-live="polite"></p></div></form>' +
          (isStudent ? Papers.cardHtml(p.id) : '') + '</details>';
      }).join('') : '<p class="empty">' + (mineOnly ? 'No students of your own yet. Choose "Everyone" to see all students.' : 'No students yet. Follow the steps above to add your first one.') + '</p>');
    },

    resources: function () {
      var lib = Bank.view() === 'library';
      $('res-library').hidden = !lib; $('res-shared').hidden = lib;
      if (lib) { $('staff-resources').innerHTML = ''; Bank.render($('staff-library')); return; }
      $('staff-library').innerHTML = '';
      $('res-student').innerHTML = '<option value="">Everyone taking the subject</option>' + students().map(function (p) {
        return '<option value="' + esc(p.id) + '">Only ' + esc(p.full_name || p.email) + '</option>';
      }).join('');
      $('res-folders').innerHTML = Library.folders().map(function (f) { return '<option value="' + esc(f) + '">'; }).join('');
      if (!D.resources.length) $('res-share').open = true;
      Library.render($('staff-resources'), true);
    },

    intros: function (root) { Intros.render(root); },

    lessons: function (root) { Lessons.render(root); },

    templates: function (root) { Templates.render(root); },

    settings: function (root) {
      root.innerHTML = settingsHtml([
        ['email_handed_in', 'A student hands in work', 'So you know there\'s something to mark'],
        ['email_messages', 'A student sends a message', 'Including comments on homework'],
        ['email_reminders', 'Work is missing', 'The day after a due date, if a student hasn\'t handed in'],
      ]);
    },
  };

  // --- Paying for lessons (Stripe) ------------------------------------------------------------------
  // Families set up Direct Debit (or a card or Apple Pay) on Stripe's own page: no card or bank details
  // ever touch this website. Tutors confirm each lesson happened; it's charged about an hour later.
  var Pay = (function () {
    var mode = null;
    var TZ = 'Europe/London';
    function money(p) { return '£' + (p / 100).toFixed(2).replace(/\.00$/, ''); }
    function when(at) {
      return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(at)) + ', ' +
        new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(at)).replace(' ', '').toLowerCase();
    }
    function ukKey(d) { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d); }
    function lengthText(m) { return m % 60 ? (m >= 60 ? Math.floor(m / 60) + 'h ' : '') + (m % 60) + ' min' : (m / 60) + (m === 60 ? ' hour' : ' hours'); }
    function billingOf(id) { return by(D.billing || [], 'student_id', id)[0] || null; }
    function rateOf(id) { var p = id === me.id ? me : profileOf(id); return p && p.hourly_rate_pence ? p.hourly_rate_pence : 0; }
    function fullPrice(s) { return Math.round(rateOf(s.student_id) * s.minutes / 60); }
    function feePercent() { return D.business ? D.business.late_cancel_percent : 100; }
    function defaultFee(s) { return Math.round(fullPrice(s) * feePercent() / 100); }
    function amountOf(s) {
      if (s.amount_pence != null) return s.amount_pence;
      if (s.status === 'late_cancel' && s.cancel_fee_pence != null) return s.cancel_fee_pence;
      return fullPrice(s);
    }
    function feeRule() {
      var p = feePercent();
      return p >= 100 ? 'the full lesson price' : p <= 0 ? 'nothing' : p + '% of the lesson price';
    }
    // An hour after it's confirmed (or after payments are set up), and never before the lesson itself
    function chargeAt(s) {
      var b = billingOf(s.student_id) || {};
      return new Date(Math.max(new Date(s.marked_at || 0).getTime() + 3600000, new Date(b.set_up_at || 0).getTime() + 3600000, new Date(s.starts_at).getTime()));
    }
    // "in the next few minutes", "at about 10:25pm" or "on Tue 29 Dec at about 5:00pm"
    function chargeWhen(s) {
      var at = chargeAt(s);
      if (at <= new Date()) return 'in the next few minutes';
      var time = when(at).split(', ').pop();
      return ukKey(at) === ukKey(new Date()) ? 'at about ' + time : 'on ' + when(at).replace(', ' + time, '') + ' at about ' + time;
    }
    // --- Cancellations: we care how much notice they gave, and why ---
    var REASONS = [['ill', 'Ill'], ['emergency', 'Family emergency'], ['school', 'School event or trip'], ['exams', 'Exams or revision'],
      ['holiday', 'Holiday'], ['forgot', 'Forgot, or didn\'t turn up'], ['tutor', 'Tutor couldn\'t make it'], ['other', 'Something else']];
    function reasonText(r) { var x = REASONS.filter(function (p) { return p[0] === r; })[0]; return x ? x[1] : 'Something else'; }
    function noticeMins(startsAt, toldAt) { return Math.round((new Date(startsAt) - new Date(toldAt)) / 60000); }
    function noticeText(m) {
      if (m <= 0) return 'no notice';
      if (m < 60) return m + (m === 1 ? ' minute\'s' : ' minutes\'') + ' notice';
      if (m < 120) return '1 hour\'s notice';
      if (m < 2880) return Math.floor(m / 60) + ' hours\' notice';
      return Math.floor(m / 1440) + ' days\' notice';
    }
    // The house rule, as a suggestion: the tutor always makes the final call.
    function suggestion(s) {
      var m = noticeMins(s.starts_at, s.cancelled_at);
      if (s.cancel_reason === 'tutor') return { charge: false, why: 'the tutor cancelled' };
      if (m >= 1440) return { charge: false, why: '24 hours\' notice or more' };
      if (s.cancel_reason === 'ill' || s.cancel_reason === 'emergency') return { charge: false, why: 'illness or an emergency' };
      return { charge: true, why: m <= 0 ? 'no notice' : 'under 24 hours\' notice' };
    }
    function cancelLine(s) {
      return 'Cancelled with ' + noticeText(noticeMins(s.starts_at, s.cancelled_at)) + ' &middot; ' + esc(reasonText(s.cancel_reason)) +
        (s.cancel_note ? ' &middot; &ldquo;' + esc(s.cancel_note) + '&rdquo;' : '');
    }
    // Shared between tutors, and nobody has said they're taking it: any of them may have taught it
    function openToTeam(x) {
      var p = profileOf(x.student_id), key = ukKey(new Date(x.starts_at));
      return teamOf(p).length > 1 && isMine(p) && !(D.covers || []).some(function (c) { return c.lesson_id === x.lesson_id && c.lesson_date === key && c.tutor_id; });
    }
    // Lessons waiting for a tutor to say what happened
    function checks() { return (D.sessions || []).filter(function (x) { return x.status === 'to_check' && (x.tutor_id === me.id || openToTeam(x)); }); }
    function pendingCancel(s) { return s.status === 'to_check' && !!s.cancelled_at; }
    function showsAmount(s) { return s.status !== 'cancelled' && s.charge_status !== 'free' && !pendingCancel(s); }

    // What a lesson's line says, for families (forStaff adds the detail tutors need)
    function statusOf(s, forStaff) {
      if (pendingCancel(s)) return forStaff ? ['Cancelled: decide whether to charge', 'is-due'] : ['You cancelled. Your tutor will confirm.', ''];
      if (s.status === 'to_check') return forStaff ? ['To confirm', 'is-due'] : ['Waiting for your tutor to confirm', ''];
      if (s.status === 'cancelled') return [s.cancelled_at ? 'Cancelled, not charged' : 'Didn\'t happen, not charged', ''];
      if (s.charge_status === 'free') return [s.status === 'happened' ? 'Free lesson' : 'Free lesson, cancelled', 'is-marked'];
      var late = s.status === 'late_cancel' ? 'Late cancellation: ' : '';
      if (s.charge_status === 'paid') return [late + 'paid', 'is-marked'];
      if (s.charge_status === 'processing') return [late + 'Direct Debit going through', 'is-handed-in'];
      if (s.charge_status === 'refunded') return [late + 'refunded', ''];
      if (s.charge_status === 'failed') return [late + (forStaff ? 'payment failed' + (s.charge_error ? ': ' + s.charge_error : '') : 'payment didn\'t go through. We\'ll be in touch.'), 'is-overdue'];
      var b = billingOf(s.student_id);
      if (!b || b.status !== 'active') return [late + 'to pay once payments are set up', 'is-due'];
      if (!rateOf(s.student_id)) return [late + (forStaff ? 'no price set (Students tab)' : 'to pay'), 'is-due'];
      return [late + 'payment goes out ' + chargeWhen(s), 'is-handed-in'];
    }
    // Marked, not charged yet, and the family is set up to pay (one that was cut off half way counts after an hour)
    function canCharge(s) {
      var b = billingOf(s.student_id);
      return (s.status === 'happened' || s.status === 'late_cancel') && !s.charge_status && b && b.status === 'active' && amountOf(s) > 0 &&
        rateOf(s.student_id) > 0 && new Date(s.starts_at) <= new Date() && (!s.charge_claimed_at || new Date() - new Date(s.charge_claimed_at) > 3600000);
    }
    // Still needs something: confirming, charging, or sorting out. Everything else is done.
    function isActive(s) {
      return s.status === 'to_check' || ((s.status === 'happened' || s.status === 'late_cancel') && (!s.charge_status || s.charge_status === 'processing' || s.charge_status === 'failed'));
    }
    // The two things an active lesson goes through: confirmed, then paid
    function stepsHtml(s) {
      var who = s.marked_by === me.id ? 'You' : firstName(nameOf(s.marked_by)), b = billingOf(s.student_id), one, two;
      var tutor = s.tutor_id === me.id ? 'you' : firstName(nameOf(s.tutor_id));
      if (pendingCancel(s)) one = ['wait', 'Cancelled', 'waiting for ' + tutor + ' to decide whether to charge'];
      else if (s.status === 'to_check') one = ['wait', 'Not confirmed yet', 'waiting for ' + tutor];
      else one = ['ok', s.status === 'late_cancel' ? 'Late cancellation, ' + (who === 'You' ? 'you' : who) + ' chose to charge it' : 'Confirmed by ' + (who === 'You' ? 'you' : who), when(s.marked_at || s.starts_at)];
      if (s.status === 'to_check') two = ['off', 'Payment', 'nothing is taken until it\'s confirmed'];
      else if (s.charge_status === 'processing') two = ['wait', 'Direct Debit going through', 'takes about three working days'];
      else if (s.charge_status === 'failed') two = ['bad', 'Payment failed', s.charge_error || (s.charged_at ? 'tried ' + when(s.charged_at) : '')];
      else if (!b || b.status !== 'active') two = ['bad', 'Can\'t be charged yet', 'the family hasn\'t set up payments'];
      else if (!amountOf(s) || !rateOf(s.student_id)) two = ['bad', 'Can\'t be charged yet', 'there\'s no price on the student\'s card'];
      else two = ['wait', 'Not paid yet', 'goes out by itself ' + chargeWhen(s)];
      return '<ul class="pay-steps">' + [one, two].map(function (x) {
        return '<li class="is-' + x[0] + '"><span class="pay-dot" aria-hidden="true">' + ({ ok: '&#10003;', bad: '!' }[x[0]] || '') + '</span><span><strong>' + esc(x[1]) + '</strong>' + (x[2] ? '<span class="pay-step-more">' + esc(cap(x[2])) + '</span>' : '') + '</span></li>'; }).join('') + '</ul>';
    }
    // Who said what, and when it was charged: "Jeet said it happened, Mon 28 Dec, 9:24pm"
    function trailHtml(s) {
      var out = [];
      if (s.marked_by && s.marked_at) {
        out.push(esc(s.marked_by === me.id ? 'You' : firstName(nameOf(s.marked_by))) + ' ' + (s.status === 'happened' ? 'said it happened' : s.status === 'late_cancel' ? 'chose to charge it' : 'marked it as not charged') + ', ' + esc(when(s.marked_at)));
      }
      if (s.charged_at && s.charge_status !== 'free') out.push((s.charge_status === 'failed' ? 'Tried ' : 'Charged ') + esc(when(s.charged_at)));
      return out.length ? '<p class="portal-muted portal-small pay-note">' + out.join(' &middot; ') + '</p>' : '';
    }
    function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
    function testBanner() {
      return mode === 'test' ? '<p class="pay-test">Test mode: no real money is taken. Use Stripe\'s test bank details.</p>' : '';
    }
    function loadMode() {
      if (mode !== null) return;
      mode = '';
      client.functions.invoke('payments', { body: { action: 'info' } }).then(function (res) {
        mode = (res.data && res.data.mode) || '';
        if (mode === 'test') document.querySelectorAll('[data-pay-banner]').forEach(function (el) { el.innerHTML = testBanner(); });
      }).catch(function () { /* the banner is only a nicety */ });
    }
    function call(body) {
      return client.functions.invoke('payments', { body: body }).then(function (res) {
        if (res.error) {
          return (res.error.context && res.error.context.json ? res.error.context.json() : Promise.resolve({})).catch(function () { return {}; })
            .then(function (j) { throw new Error(j.error || 'Something went wrong. Please try again.'); });
        }
        if (res.data && res.data.error) throw new Error(res.data.error);
        return res.data;
      });
    }

    // --- The student's Payments tab ---
    function studentHtml() {
      loadMode();
      var b = billingOf(me.id), rate = rateOf(me.id);
      var list = (D.sessions || []).filter(function (x) { return x.student_id === me.id; });
      var box;
      if (b && b.status === 'active') {
        box = '<p class="pay-ok"><span aria-hidden="true">&#10003;</span> <strong>' + esc(b.method_label || 'Payments set up') + '</strong></p>' +
          '<p class="portal-muted">Set up ' + esc(formatDate(b.set_up_at, true)) + '. Each lesson is paid automatically about an hour after your tutor confirms it, and Stripe emails a receipt every time.</p>' +
          '<div class="intro-actions"><button type="button" class="text-button" data-pay-setup>Change how you pay</button></div>';
      } else {
        box = '<p>Lessons are paid automatically about an hour after your tutor confirms each one, by <strong>Direct Debit</strong>. You can use a card, Apple Pay or Google Pay instead if you prefer.</p>' +
          '<p class="portal-muted portal-small">You enter your details on Stripe\'s secure page, not on our website, so we never see or store them. Stripe handles payments for millions of businesses.</p>' +
          (b && b.status === 'pending' ? '<p class="portal-muted portal-small">If you\'ve just finished on Stripe\'s page, it will show here within a few minutes.</p>' : '') +
          '<div class="intro-actions"><button type="button" class="btn" data-pay-setup>Set up payments</button>' +
          '<button type="button" class="btn btn-ghost" data-pay-share>Send the link to a parent</button></div>';
      }
      return '<div data-pay-banner>' + testBanner() + '</div>' +
        '<h2 class="portal-section-title">Paying for lessons</h2>' +
        '<div class="window"><div class="form pay-box">' + box +
        (me.free_lessons ? '<p class="pay-free"><strong>You have ' + (me.free_lessons === 1 ? 'a free lesson' : me.free_lessons + ' free lessons') + '.</strong> ' + (me.free_lessons === 1 ? 'It\'s' : 'They\'re') + ' used automatically, starting with your next lesson.</p>' : '') +
        (rate ? '<p class="portal-muted portal-small">Your lessons are ' + money(rate) + ' an hour.</p>' : '') +
        '<p class="portal-muted portal-small">Can\'t make a lesson? Cancel it from &ldquo;Your next lesson&rdquo; on the Today page. With 24 hours\' notice or more it\'s free. With less, a late cancellation fee (' + feeRule() + ') may be charged, unless you\'re ill or it\'s an emergency.</p>' +
        '<p class="form-status" role="status" aria-live="polite"></p></div></div>' +
        '<h2 class="portal-section-title">Your lessons</h2>' +
        (list.length ? '<ul class="pay-list">' + list.map(function (x) {
          var st = statusOf(x, false), amt = amountOf(x);
          return '<li class="pay-row"><div><p class="pay-when">' + esc(when(x.starts_at)) + '</p><p class="portal-muted portal-small">' +
            esc((x.subject || 'Maths') + ', ' + lengthText(x.minutes)) + '</p></div>' +
            '<span class="pay-amt">' + (amt && showsAmount(x) ? money(amt) : '') + '</span>' +
            '<span class="chip-status ' + st[1] + '">' + esc(cap(st[0])) + '</span>' +
            (x.cancelled_at ? '<p class="portal-muted portal-small pay-note">' + cancelLine(x) + '</p>' : '') + '</li>';
        }).join('') + '</ul>' : '<p class="empty">Your lessons will appear here after each one, with what\'s been paid.</p>');
    }

    // --- The lesson register, in the tutors' Lessons tab ---
    // part: 'asks' is what needs an answer now, 'record' is everything already dealt with, folded away.
    function registerHtml(who, part) {
      loadMode();
      var admin = me.role === 'admin';
      var mine = function (x) { return x.tutor_id === me.id || (x.status === 'to_check' && openToTeam(x)); };
      // An admin's record always covers every tutor, with the lessons other tutors still have to confirm
      if (admin) who = part === 'record' ? 'all' : 'mine';
      var all = (D.sessions || []).filter(function (x) { return who === 'all' || mine(x); });
      var byDate = function (a, b) { return new Date(a.starts_at) - new Date(b.starts_at); };
      var others = admin ? all.filter(function (x) { return x.status === 'to_check' && !mine(x); }).sort(byDate) : [];
      var check = all.filter(function (x) { return x.status === 'to_check' && !x.cancelled_at; }).sort(byDate);
      var cancels = all.filter(pendingCancel).sort(byDate);
      // how: 'ask' has the buttons to confirm it, 'active' and 'done' are for the two halves of the record
      var row = function (x, how) {
        var ask = how === 'ask' || x.status === 'to_check', live = how === 'active';
        var st = statusOf(x, true), amt = amountOf(x), id = esc(x.id), acts;
        if (ask && x.cancelled_at) {
          // A cancellation waiting for the tutor's decision, with the house rule's suggestion first.
          var sg = suggestion(x);
          var no = '<button type="button" class="' + (sg.charge ? 'text-button' : 'btn btn-small') + '" data-mark="cancelled" data-id="' + id + '">Don\'t charge</button>';
          var full = fullPrice(x);
          var yes = '<span class="fee-box"><label class="fee-input"><span>Fee £</span><input type="number" inputmode="decimal" min="0" step="0.01"' + (full ? ' max="' + (full / 100).toFixed(2) + '"' : '') +
            ' value="' + (defaultFee(x) / 100).toFixed(2) + '" data-fee aria-label="Late cancellation fee in pounds"></label>' +
            (full ? '<span class="portal-muted portal-small">of ' + money(full) + '</span>' : '') +
            '<button type="button" class="' + (sg.charge ? 'btn btn-small' : 'text-button') + '" data-mark="late_cancel" data-id="' + id + '">Charge as a late cancellation</button></span>';
          acts = '<p class="pay-suggest">Suggested: <strong>' + (sg.charge ? 'charge' : 'don\'t charge') + '</strong> (' + esc(sg.why) + ')</p>' +
            (sg.charge ? yes + no : no + yes) +
            (new Date(x.starts_at) <= new Date() ? '<button type="button" class="text-button" data-mark="happened" data-id="' + id + '">It happened after all</button>' : '') +
            '<button type="button" class="text-button" data-undo-cancel="' + id + '">Undo the cancellation</button>';
        } else if (ask) {
          var team = teamOf(profileOf(x.student_id));
          acts = (team.length > 1 ? team.slice().sort(function (a, b) { return (b === me.id) - (a === me.id); }).map(function (t) {
              return '<button type="button" class="btn btn-small' + (t === me.id ? '' : ' btn-ghost') + '" data-taught="' + esc(t) + '" data-id="' + id + '">' + (t === me.id ? 'I' : esc(firstName(nameOf(t)))) + ' taught it</button>'; }).join('')
            : '<button type="button" class="btn btn-small" data-mark="happened" data-id="' + id + '">Yes, it happened</button>') +
            '<button type="button" class="text-button" data-cancel-open data-lesson="' + esc(x.lesson_id) + '" data-date="' + ukKey(new Date(x.starts_at)) + '" data-starts="' + esc(x.starts_at) + '">No, it was cancelled</button>';
        } else {
          var change = (!x.charge_status || x.charge_status === 'free') && !x.charge_claimed_at ? '<button type="button" class="text-button" data-mark="to_check" data-id="' + id + '">Change</button>' : '';
          acts = live ? (admin && canCharge(x) ? '<button type="button" class="btn btn-small" data-pay-now="' + id + '">Charge ' + money(amt) + ' now</button>' : '') + change +
              (admin && x.charge_status === 'failed' ? '<button type="button" class="btn btn-small" data-pay-retry="' + id + '">Try again</button>' : '') +
              (x.charge_status === 'failed' ? '<button type="button" class="text-button" data-mark="cancelled" data-id="' + id + '">Don\'t charge</button>' : '')
            : moreMenu(firstName(nameOf(x.student_id)) + ', ' + when(x.starts_at), [change, admin && x.charge_status === 'paid' ? '<button type="button" class="text-button res-delete" data-pay-refund="' + id + '">Refund</button>' : '']);
        }
        return '<li class="pay-row' + (how === 'ask' ? ' is-ask' : how === 'done' ? ' is-done' : '') + '"><div><p class="pay-when">' + esc(firstName(nameOf(x.student_id))) + ', ' + esc(when(x.starts_at)) + '</p>' +
          '<p class="portal-muted portal-small">' + esc((x.subject || 'Maths') + ', ' + lengthText(x.minutes)) + (who === 'all' && x.tutor_id !== me.id ? ', with ' + esc(firstName(nameOf(x.tutor_id))) : '') + '</p></div>' +
          '<span class="pay-amt">' + (amt && showsAmount(x) ? money(amt) : '') + '</span>' +
          (live || (ask && !x.cancelled_at) ? '' : '<span class="chip-status ' + st[1] + '">' + esc(cap(st[0])) + '</span>') +
          (x.cancelled_at ? '<p class="portal-small pay-note">' + cancelLine(x) + '</p>' : '') +
          (live ? stepsHtml(x) : ask ? '' : trailHtml(x)) +
          '<div class="intro-actions pay-acts">' + acts + '</div></li>';
      };
      if (part === 'record') {
        var act = others.concat(all.filter(function (x) { return x.status !== 'to_check' && isActive(x); }).sort(byDate));
        var done = all.filter(function (x) { return !isActive(x); });
        var failed = act.filter(function (x) { return x.charge_status === 'failed'; }).length;
        var ready = act.filter(canCharge), own = check.length + cancels.length - others.length;
        var news = [];
        if (failed) news.push('<strong class="is-bad">' + plural(failed, 'payment') + ' didn\'t go through</strong>');
        if (others.length) news.push(others.length + ' not confirmed yet');
        if (ready.length) news.push(ready.length + ' confirmed, waiting to be paid (' + money(ready.reduce(function (t, x) { return t + amountOf(x); }, 0)) + ')');
        var group = function (key, title, note, list, how, empty, open) {
          return fold(key, title + ' <span class="pay-count">' + list.length + '</span>', note, list.length ? '<ul class="pay-list">' + list.slice(0, 40).map(function (x) { return row(x, how); }).join('') + '</ul>' +
            (list.length > 40 ? '<p class="portal-muted portal-small">The latest 40 of ' + list.length + '.</p>' : '') : '<p class="empty">' + empty + '</p>', open);
        };
        return fold('lessons-register', 'Lesson register and payments', news.length ? news.join(' &middot; ') : 'Nothing waiting. Past lessons and what was paid',
          (admin && own > 0 ? '<p class="portal-muted portal-small">' + (own === 1 ? 'One of your own lessons needs' : own + ' of your own lessons need') + ' an answer, at the top of this page.</p>' : '') +
          group('register-active', 'Active', 'Waiting to be confirmed or paid', act, 'active', 'Nothing waiting. Every lesson is confirmed and paid.', true) +
          group('register-done', 'Done', 'Paid, free, refunded, or cancelled without a charge', done, 'done', 'Lessons move here once they\'re paid, or cancelled without a charge.', false) + feeSettingHtml(), admin && act.length > 0);
      }
      return '<div class="register-wrap"><div data-pay-banner>' + testBanner() + '</div>' +
        (cancels.length ? '<section class="register"><h2 class="portal-section-title">Cancellations: charge or not?</h2>' +
          '<p class="portal-muted portal-small">The suggestion follows the 24-hour rule: free with 24 hours\' notice or more, or if they\'re ill or it\'s an emergency. You make the final call, and can change the fee for each one. If you charge one, it goes out about an hour later, and never before the lesson time.</p>' +
          '<ul class="pay-list">' + cancels.map(function (x) { return row(x, 'ask'); }).join('') + '</ul></section>' : '') +
        (check.length ? '<section class="register"><h2 class="portal-section-title">Did these lessons happen?</h2>' +
          '<p class="portal-muted portal-small">Only lessons marked as happened are charged, about an hour after you confirm. Pressed the wrong button? You can change it until then.</p>' +
          '<ul class="pay-list">' + check.map(function (x) { return row(x, 'ask'); }).join('') + '</ul></section>' : '') + '</div>';
    }

    // The default late cancellation fee: an admin sets it; tutors see it.
    function feeSettingHtml() {
      if (me.role !== 'admin') return '<p class="portal-muted portal-small fee-setting">Late cancellation fee: ' + feeRule() + ' by default (set by an admin).</p>';
      return '<form class="fee-setting" data-fee-setting><label for="fee-pct">Late cancellation fee, by default:</label>' +
        '<span class="fee-input"><input id="fee-pct" name="pct" type="number" inputmode="numeric" min="0" max="100" step="5" value="' + feePercent() + '"><span>% of the lesson price</span></span>' +
        '<button class="btn btn-small" type="submit">Save</button><span class="form-status portal-small" role="status" aria-live="polite"></span></form>';
    }
    document.addEventListener('submit', function (e) {
      var f = e.target;
      if (!f.hasAttribute || !f.hasAttribute('data-fee-setting')) return;
      e.preventDefault();
      var v = Math.round(Number(f.pct.value));
      if (!(v >= 0 && v <= 100)) return say(f, 'Choose 0 to 100.', 'error');
      busy(f, true);
      client.rpc('set_late_cancel_percent', { p_percent: v }).then(check).then(function () { D.business.late_cancel_percent = v; return refresh(); })
        .catch(function (err) { busy(f, false); say(f, friendly(err), 'error'); });
    });

    // --- The cancel form: students cancel ahead; tutors record one (and when they were told) ---
    function cancelOf(lessonId, key) {
      return (D.sessions || []).filter(function (x) {
        return x.lesson_id === lessonId && x.cancelled_at && x.status !== 'happened' && ukKey(new Date(x.starts_at)) === key;
      })[0] || null;
    }
    // A UK wall-clock time (date key + minutes after midnight) as an exact moment.
    function ukMoment(key, mins) {
      var a = key.split('-'), guess = Date.UTC(+a[0], a[1] - 1, +a[2], 0, mins), o = {};
      new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        .formatToParts(new Date(guess)).forEach(function (p) { o[p.type] = p.value; });
      var wall = Date.UTC(+o.year, o.month - 1, +o.day, +o.hour, +o.minute);
      return new Date(guess - (wall - guess)).toISOString();
    }
    function localInput(d) { var z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 16); }
    function cancelForm(o) {
      var u = 'cf' + Math.random().toString(36).slice(2, 7), now = localInput(new Date());
      return '<form class="form cancel-form" data-lesson="' + esc(o.lesson) + '"' + (o.date ? ' data-date="' + esc(o.date) + '" data-starts="' + esc(o.starts) + '"' : '') + (o.staff ? ' data-staff' : '') + '>' +
        (o.dates ? '<div class="field"><label for="' + u + '-d">Which lesson?</label><select id="' + u + '-d" name="date">' +
          o.dates.map(function (d) { return '<option value="' + esc(d.key) + '" data-starts="' + esc(d.starts) + '">' + esc(d.label) + '</option>'; }).join('') + '</select></div>' : '') +
        '<div class="field"><label for="' + u + '-r">Why can\'t ' + (o.staff ? 'they' : 'you') + ' make it?</label><select id="' + u + '-r" name="reason" required><option value="">Choose…</option>' +
          REASONS.filter(function (r) { return o.staff || r[0] !== 'tutor'; }).map(function (r) { return '<option value="' + r[0] + '">' + esc(r[1]) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="' + u + '-n">Anything to add? <span class="portal-muted">(optional)</span></label><input id="' + u + '-n" name="note" maxlength="500" autocomplete="off"></div>' +
        (o.staff ? '<div class="field"><label for="' + u + '-t">When did they tell you?</label><input id="' + u + '-t" name="told" type="datetime-local" value="' + now + '" max="' + now + '"></div>' : '') +
        '<p class="pay-notice portal-small" data-notice></p>' +
        '<div class="intro-actions"><button class="btn btn-small" type="submit">' + (o.staff ? 'Record the cancellation' : 'Cancel this lesson') + '</button>' +
        '<button type="button" class="text-button" data-cancel-close>Keep the lesson</button></div>' +
        '<p class="form-status" role="status" aria-live="polite"></p></form>';
    }
    function cancelParts(form) {
      var opt = form.date ? form.date.selectedOptions[0] : null;
      var told = form.told && form.told.value ? new Date(form.told.value) : new Date();
      return { date: opt ? opt.value : form.dataset.date, starts: opt ? opt.dataset.starts : form.dataset.starts, told: told, reason: form.reason.value };
    }
    function updateNotice(form) {
      var c = cancelParts(form), m = noticeMins(c.starts, c.told), el = form.querySelector('[data-notice]');
      var text = (form.hasAttribute('data-staff') ? 'They gave ' : 'That\'s ') + noticeText(m) + '.';
      if (form.hasAttribute('data-staff')) {
        if (c.reason) { var sg = suggestion({ starts_at: c.starts, cancelled_at: c.told, cancel_reason: c.reason }); text += ' Suggested: ' + (sg.charge ? 'charge' : 'don\'t charge') + ' (' + sg.why + '). You decide next.'; }
      } else if (m < 1440) text += feePercent() > 0 ? ' With under 24 hours\' notice, a late cancellation fee (' + feeRule() + ') may be charged, unless you\'re ill or it\'s an emergency.' : '';
      else text += ' Cancelling with 24 hours\' notice or more is free.';
      el.textContent = text;
      el.classList.toggle('is-warn', !form.hasAttribute('data-staff') && m < 1440);
    }
    function openCancel(btn) {
      var holder = btn.closest('.pay-row, .lesson-row, .next-lesson-wrap');
      var open = holder.parentNode.querySelector('.cancel-form');
      if (open) open.remove();
      var o = { lesson: btn.dataset.lesson, staff: staff };
      if (btn.dataset.date) { o.date = btn.dataset.date; o.starts = btn.dataset.starts; }
      else o.dates = Lessons.coming((D.lessons || []).filter(function (l) { return l.id === btn.dataset.lesson; }), 35)
        .filter(function (r) { return !r.cancel && !r.live; }).slice(0, 6)
        .map(function (r) { return { key: r.key, starts: ukMoment(r.key, r.start), label: Lessons.dayLabel(r.key) + ', ' + Lessons.clock(r.start) }; });
      if (o.dates && !o.dates.length) return alert('There are no upcoming lessons to cancel.');
      holder.insertAdjacentHTML('afterend', '<div class="window cancel-box">' + cancelForm(o) + '</div>');
      var form = holder.nextElementSibling.querySelector('form');
      updateNotice(form);
      form.reason.focus();
    }
    document.addEventListener('change', function (e) { var f = e.target.closest('.cancel-form'); if (f) updateNotice(f); });
    document.addEventListener('input', function (e) { var f = e.target.closest('.cancel-form'); if (f && e.target.name === 'told') updateNotice(f); });
    document.addEventListener('submit', function (e) {
      var form = e.target;
      if (!form.classList.contains('cancel-form')) return;
      e.preventDefault();
      var c = cancelParts(form);
      if (!c.reason) return say(form, 'Please choose a reason.', 'error');
      busy(form, true); say(form, 'Saving…');
      client.rpc('cancel_lesson', { p_lesson: form.dataset.lesson, p_date: c.date, p_reason: c.reason, p_note: form.note.value.trim(),
        p_told_at: form.told ? c.told.toISOString() : null }).then(check).then(refresh)
        .catch(function (err) { busy(form, false); say(form, friendly(err), 'error'); });
    });

    // A tutor gets a student's set-up link to send to a parent.
    function shareLink(url, name) {
      var text = 'Hi, here\'s the secure Stripe link to set up payments for ' + (name || 'lessons') + ' with ' + AREAS[area].brand + '. ' +
        'Lessons are then paid automatically about an hour after each one is confirmed, by Direct Debit (or card or Apple Pay if you prefer): ' + url;
      return '<div class="pay-share"><p class="portal-small">This link works for 24 hours. Send it to the parent:</p>' +
        '<input class="pay-url" readonly value="' + esc(url) + '">' +
        '<div class="intro-actions"><a class="btn btn-small btn-wa" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(text) + '">WhatsApp it</a>' +
        '<button type="button" class="text-button" data-pay-copy>Copy link</button></div></div>';
    }

    document.addEventListener('click', function (e) {
      var setup = e.target.closest('[data-pay-setup]');
      var share = e.target.closest('[data-pay-share]');
      if (setup || share) {
        var btn = setup || share, box = btn.closest('.form');
        btn.disabled = true;
        if (box) say(box, 'Opening Stripe…');
        call({ action: 'setup' }).then(function (r) {
          if (setup) { location.href = r.url; return; }
          btn.disabled = false;
          if (box) say(box, '');
          var text = 'Could you set up payments for my lessons? It\'s Stripe\'s secure page, and lessons are then paid automatically after each one: ' + r.url;
          if (navigator.share) navigator.share({ title: AREAS[area].brand + ' payments', text: text }).catch(function () { /* closed */ });
          else window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
        }).catch(function (err) { btn.disabled = false; if (box) say(box, friendly(err), 'error'); else alert(friendly(err)); });
        return;
      }
      var link = e.target.closest('[data-pay-link]');
      if (link) {
        var holder = link.parentNode.querySelector('.pay-link-box');
        link.disabled = true;
        call({ action: 'setup', student_id: link.dataset.payLink }).then(function (r) {
          link.disabled = false;
          holder.innerHTML = shareLink(r.url, firstName(nameOf(link.dataset.payLink)));
        }).catch(function (err) { link.disabled = false; holder.innerHTML = '<p class="form-status is-error">' + esc(friendly(err)) + '</p>'; });
        return;
      }
      var copy = e.target.closest('[data-pay-copy]');
      if (copy) {
        var input = copy.closest('.pay-share').querySelector('.pay-url');
        input.select();
        (navigator.clipboard ? navigator.clipboard.writeText(input.value) : Promise.reject()).then(function () { copy.textContent = 'Copied'; })
          .catch(function () { document.execCommand('copy'); copy.textContent = 'Copied'; });
        return;
      }
      var opener = e.target.closest('[data-cancel-open]');
      if (opener) { openCancel(opener); return; }
      var close = e.target.closest('[data-cancel-close]');
      if (close) { close.closest('.cancel-box').remove(); return; }
      var undo = e.target.closest('[data-undo-cancel]');
      if (undo) {
        if (!confirm('Undo this cancellation? The lesson goes back to normal.')) return;
        undo.disabled = true;
        client.rpc('undo_cancel', { p_id: undo.dataset.undoCancel }).then(check).then(refresh)
          .catch(function (err) { undo.disabled = false; alert(friendly(err)); });
        return;
      }
      var tg = e.target.closest('[data-taught]');
      if (tg) {
        tg.disabled = true;
        client.rpc('lesson_taught', { p_id: tg.dataset.id, p_tutor: tg.dataset.taught }).then(check).then(refresh)
          .catch(function (err) { tg.disabled = false; alert(friendly(err)); });
        return;
      }
      var mark = e.target.closest('[data-mark]');
      if (mark) {
        var args = { p_id: mark.dataset.id, p_status: mark.dataset.mark };
        if (mark.dataset.mark === 'late_cancel') {
          var box = mark.closest('.pay-row').querySelector('[data-fee]');
          var pence = Math.round(Number(String(box.value).replace(/[£,\s]/g, '')) * 100);
          if (!(pence >= 0)) { box.focus(); return alert('Type the fee in pounds, like 15 or 12.50.'); }
          if (box.max && pence > Math.round(Number(box.max) * 100)) { box.focus(); return alert('The fee can\'t be more than the lesson price.'); }
          if (pence === 0 && !confirm('A fee of £0 means not charging. Mark it as not charged?')) return;
          args.p_fee_pence = pence;
        }
        mark.disabled = true;
        client.rpc('mark_lesson', args).then(check).then(refresh)
          .catch(function (err) { mark.disabled = false; alert(friendly(err)); });
        return;
      }
      var refund = e.target.closest('[data-pay-refund]');
      if (refund) {
        if (!confirm('Refund this lesson in full? The family gets the money back in 5 to 10 days.')) return;
        refund.disabled = true;
        call({ action: 'refund', session_id: refund.dataset.payRefund }).then(refresh).catch(function (err) { refund.disabled = false; alert(friendly(err)); });
        return;
      }
      var now = e.target.closest('[data-pay-now]');
      if (now) {
        var ses = by(D.sessions, 'id', now.dataset.payNow)[0];
        if (!ses || !confirm('Charge ' + firstName(nameOf(ses.student_id)) + '\'s family ' + money(amountOf(ses)) + ' now for ' + when(ses.starts_at) + '? If you leave it, it goes out by itself ' + chargeWhen(ses) + '.')) return;
        now.disabled = true;
        call({ action: 'charge', session_id: ses.id }).then(function (r) {
          return refresh().then(function () { if (r && r.status === 'failed') alert('The payment didn\'t go through. ' + (r.error || '')); });
        }).catch(function (err) { now.disabled = false; alert(friendly(err)); });
        return;
      }
      var retry = e.target.closest('[data-pay-retry]');
      if (retry) {
        retry.disabled = true;
        call({ action: 'retry', session_id: retry.dataset.payRetry }).then(refresh).catch(function (err) { retry.disabled = false; alert(friendly(err)); });
      }
    });

    return { studentHtml: studentHtml, registerHtml: registerHtml, billingOf: billingOf, money: money, amountOf: amountOf, lengthText: lengthText, cancelOf: cancelOf,
      ukMoment: ukMoment, pendingCancel: pendingCancel, when: when,
      checks: checks, toCheck: function () { return checks().length; } };
  })();

  // --- Weekly lessons and Google Meet (tutors) --------------------------------------------------------
  // Every tutor can see and set up every student's weekly lesson. Once an admin connects Google, each
  // lesson gets a calendar invitation with its own Google Meet link (the google-meet Edge Function).
  var Lessons = (function () {
    var TZ = 'Europe/London';
    var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    var ORDER = [1, 2, 3, 4, 5, 6, 0];
    var root = null, who = 'mine', editing = null, flash = null;

    function ukNow() {
      var o = {};
      new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        .formatToParts(new Date()).forEach(function (p) { o[p.type] = p.value; });
      return { key: o.year + '-' + o.month + '-' + o.day, mins: (+o.hour) * 60 + (+o.minute) };
    }
    function keyDate(key) { var a = key.split('-'); return new Date(Date.UTC(+a[0], a[1] - 1, +a[2], 12)); }
    function addDays(key, n) { var d = keyDate(key); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
    function dow(key) { return keyDate(key).getUTCDay(); }
    function toMins(t) { var a = String(t).split(':'); return (+a[0]) * 60 + (+a[1]); }
    function clock(mins) { mins = ((mins % 1440) + 1440) % 1440; var h = Math.floor(mins / 60), m = mins % 60; return (h % 12 || 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? 'am' : 'pm'); }
    function dayLabel(key, how) { return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: how === true ? 'short' : 'long', day: 'numeric', month: how === 'full' ? 'long' : 'short' }).format(keyDate(key)); }
    function nameOfP(id) { var p = profileOf(id); return p ? (p.full_name || p.email) : 'Someone'; }
    function lengthText(m) { return m % 60 ? (m >= 60 ? Math.floor(m / 60) + 'h ' : '') + (m % 60) + ' min' : (m / 60) + (m === 60 ? ' hour' : ' hours'); }
    function active() { return (D.lessons || []).filter(function (l) { return l.status === 'active'; }); }

    // Lessons over the next `days` (7 if not given), in UK time. Each says if it has been cancelled.
    function coming(list, days) {
      var now = ukNow(), out = [];
      for (var i = 0; i < (days || 7); i++) {
        var key = addDays(now.key, i);
        list.forEach(function (l) {
          if (l.status !== 'active' || l.weekday !== dow(key) || key < l.starts_on) return;
          var s = toMins(l.start_time), e = s + l.minutes;
          if (i === 0 && e <= now.mins) return;
          var shared = teamOf(profileOf(l.student_id)).length > 1;
          var cover = (D.covers || []).filter(function (c) { return c.lesson_id === l.id && c.lesson_date === key; })[0] || null;
          out.push({ l: l, key: key, start: s, live: i === 0 && s - 10 <= now.mins && now.mins < e, cancel: Pay.cancelOf(l.id, key), cover: cover, tutor: (cover && cover.tutor_id) || l.tutor_id, shared: shared, open: shared && !(cover && cover.tutor_id) });
        });
      }
      return out.sort(function (a, b) { return a.key === b.key ? a.start - b.start : a.key < b.key ? -1 : 1; });
    }
    function joinHtml(l, big) {
      if (l.meet_link) return '<a class="btn ' + (big ? '' : 'btn-small ') + 'btn-join" href="' + esc(hostLink(l)) + '" target="_blank" rel="noopener">Join on Google Meet</a>';
      if (l.sync_error) return '<span class="lesson-flag is-error" title="' + esc(l.sync_error) + '">Meet link failed. It will try again.</span>';
      return '<span class="lesson-flag">' + (D.meet && D.meet.connected ? 'Meet link on its way' : 'No Meet link yet') + '</span>';
    }

    // If you're the host, open the call on the Google account that owns it, so you can let people in
    function hostLink(l) {
      var m = D.meet || {}, mine = (m.hosts || {})[me.id];
      var email = l.google_owner ? (l.google_owner === me.id && mine ? mine.email : '') : (m.by === me.id ? m.email : '');
      return l.meet_link + (email ? '?authuser=' + encodeURIComponent(email) : '');
    }
    // Tutors host their own calls once they connect their Google account. (The main account's owner is already the host.)
    function myGoogleHtml() {
      var m = D.meet || {}, mine = (m.hosts || {})[me.id];
      if (!m.connected || (m.by === me.id && !mine)) return '';
      var button = function (text) { return '<div class="google-actions"><button type="button" class="btn btn-small" data-meet="connect-mine">' + text + '</button></div>'; };
      var card = function (kind, title, text, act) { return '<div class="google-card' + kind + '"><div><p class="google-title">' + title + '</p><p class="portal-muted portal-small">' + text + '</p></div>' + (act || '') + '</div>'; };
      if (!mine) return card('', 'Host your own lessons', 'Connect your Google account and you\'re the host of your lessons and intro calls: you go straight in, and you can let students in. ' +
        'Lessons you already have get a new Meet link, and Google emails those students a new invitation.', button('Connect my Google'));
      if (mine.error) return card(' is-error', 'Your Google account needs reconnecting', 'Your links still work, but changes to your lessons won\'t reach Google until you reconnect.', button('Reconnect my Google'));
      if (!mine.can_open) return card(' is-on', 'You\'re the host of your lessons', 'They\'re on ' + esc(mine.email) + '. Google didn\'t get the Meet permission, so more people will have to ask to join. Connect again and tick every box to change that.', button('Connect again'));
      return card(' is-on', 'You\'re the host of your lessons', 'They\'re on ' + esc(mine.email) + '. Use the Join button here, so Google knows you\'re the host. If someone asks to join, press Admit.' + (mine.open_error ? ' ' + esc(mine.open_error) : ''));
    }
    // For admins: tutors whose calls are still on the main account
    function notHosting(admin) {
      var m = D.meet || {};
      var names = admin ? staffList().filter(function (p) { return p.id !== m.by && !(m.hosts || {})[p.id]; }).map(function (p) { return esc(firstName(p.full_name || p.email)); }) : [];
      return names.length ? '<p class="portal-muted portal-small">Not hosting their own lessons yet: ' + names.join(', ') + '. They can press "Connect my Google" in their Lessons tab.</p>' : '';
    }
    // Whether people with the link go straight in, or wait for the Google account that owns the meeting to admit them
    function openLine(m, admin) {
      var p = function (text, bad) { return '<p class="' + (bad ? 'form-status is-error' : 'portal-muted portal-small') + '">' + text + '</p>'; };
      if (!m.can_open) return p('Anyone not signed in to the address on the invitation has to wait to be let in. ' + (admin ? 'Connect Google once more to change that.' : 'An admin can change that here.'));
      if (m.open_error) return p('Some Meet links couldn\'t be opened to everyone yet. It will try again. ' + esc(m.open_error), true);
      return p(m.waiting ? 'Opening the Meet links, so anyone with the link goes straight in. This takes a couple of minutes.' : 'Anyone with a lesson\'s link goes straight in.');
    }
    function googleHtml() {
      var m = D.meet || { connected: false }, admin = me.role === 'admin';
      var msg = flash ? '<p class="form-status is-' + (flash[1] || 'success') + '">' + esc(flash[0]) + '</p>' : '';
      if (m.connected && !m.error) {
        return '<div class="google-card is-on"><div><p class="google-title">Google Meet is connected</p>' +
          '<p class="portal-muted portal-small">Lessons and intro calls go on ' + esc(m.email || 'the connected Google account') + '\'s calendar, each with its own Meet link. Google emails the invitations.</p>' + openLine(m, admin) + notHosting(admin) + msg + '</div>' +
          '<div class="google-actions">' + (admin && !m.can_open ? '<button type="button" class="btn btn-small" data-meet="connect">Let everyone straight in</button>' : '') + '<button type="button" class="btn btn-small btn-ghost" data-meet="sync">Check for changes now</button>' +
          (admin ? '<button type="button" class="text-button" data-meet="disconnect">Disconnect</button>' : '') + '</div></div>';
      }
      return '<div class="google-card' + (m.error ? ' is-error' : '') + '"><div><p class="google-title">' + (m.error ? 'Google Meet needs reconnecting' : 'Connect Google for automatic Meet links') + '</p>' +
        '<p class="portal-muted portal-small">' + (m.error ? esc(m.error) : 'Once connected, every weekly lesson and every intro call gets its own Google Meet link and a calendar invitation, automatically.') + '</p>' + msg + '</div>' +
        '<div class="google-actions">' + (admin ? '<button type="button" class="btn btn-small" data-meet="connect">' + (m.error ? 'Reconnect Google' : 'Connect Google') + '</button>'
          : '<span class="portal-muted portal-small">An admin connects this.</span>') + '</div></div>';
    }

    // Another tutor taking one lesson: ask the others, take it, or pass it to someone (see lesson-cover.sql)
    var swap = null;
    function coverHtml(r) {
      var id = r.l.id + '|' + r.key, asked = r.cover && r.cover.asked, mine = !r.open && r.tutor === me.id, usual = r.l.tutor_id === me.id || (r.shared && isMine(profileOf(r.l.student_id)));
      var act = function (kind, text, big, tutor) { return '<button type="button" class="' + (big ? 'btn btn-small' : 'text-button') + '" data-cover-do="' + kind + '" data-slot="' + esc(id) + '"' + (tutor ? ' data-tutor="' + esc(tutor) + '"' : '') + '>' + text + '</button>'; };
      var line = !asked ? '' : '<div class="cover-line"><p><strong>' + (mine || (r.open && usual) ? 'The other tutors have been asked to teach this one.' : r.open ? 'Can you teach this one?' : esc(firstName(nameOfP(r.tutor))) + ' can\'t make this one. Can you teach it?') + '</strong></p>' +
        (mine ? act('unask', 'Never mind, I\'ll do it') : act('take', 'I\'ll teach this one', true, me.id)) + '</div>';
      // A shared student: any of their tutors can say they're taking it, with one tap
      if (r.open && usual && !asked) line = '<div class="cover-line">' + act('take', 'I\'ll teach this one', true, me.id) + '<span class="portal-muted portal-small">Optional. Lets the others know.</span></div>';
      if (swap !== id) return line;
      var may = mine || usual || me.role === 'admin', others = staffList().filter(function (p) { return r.open || p.id !== r.tutor; });
      return line + '<div class="cover-box"><p class="portal-small">For this lesson only. The time, price and Meet link stay the same, and the student is told who\'s teaching.</p><div class="intro-actions">' +
        (!mine && !asked && !(r.open && usual) ? act('take', 'I\'ll teach this one', true, me.id) : '') +
        (may && !asked ? act('ask', 'Ask the other tutors') : '') +
        (r.tutor !== r.l.tutor_id && may && !usual && !r.shared ? act('give', 'Back to ' + esc(firstName(nameOfP(r.l.tutor_id))), false, r.l.tutor_id) : '') + '</div>' +
        (may ? '<div class="cover-give"><label class="visually-hidden" for="cover-to">Give it to</label><select id="cover-to"><option value="">Give it to…</option>' + others.map(function (p) {
          return '<option value="' + esc(p.id) + '">' + (p.id === me.id ? 'Me' : esc(p.full_name || p.email)) + '</option>'; }).join('') + '</select>' + act('pick', 'Save', false) + '</div>' : '') +
        '<p class="form-status" role="status" aria-live="polite"></p></div>';
    }
    function coverDo(b) {
      var parts = b.dataset.slot.split('|'), kind = b.dataset.coverDo, tutor = b.dataset.tutor || null;
      var l = by(D.lessons, 'id', parts[0])[0], row = b.closest('.lesson-row');
      if (kind === 'pick') { tutor = row.querySelector('#cover-to').value; if (!tutor) return say(row.querySelector('.cover-box'), 'Choose a tutor first.', 'error'); }
      if (tutor) {
        var s = toMins(l.start_time), clash = coming(active(), 60).some(function (r) { return r.key === parts[1] && r.l.id !== l.id && !r.open && r.tutor === tutor && !r.cancel && r.start < s + l.minutes && s < r.start + r.l.minutes; });
        if (clash && !confirm((tutor === me.id ? 'You already have' : firstName(nameOfP(tutor)) + ' already has') + ' a lesson at that time. Change it anyway?')) return;
        if (!clash && kind === 'take' && l.tutor_id !== me.id && !isMine(profileOf(l.student_id)) && !confirm('Teach ' + firstName(nameOfP(l.student_id)) + ' on ' + dayLabel(parts[1]) + '? The student and their tutor are told.')) return;
      }
      b.disabled = true;
      client.rpc('cover_lesson', { p_lesson: parts[0], p_date: parts[1], p_tutor: tutor, p_ask: kind === 'ask' }).then(check)
        .then(function () { swap = null; return refresh(); }).catch(function (err) { b.disabled = false; alert(friendly(err)); });
    }

    function comingHtml() {
      // My lessons, ones I'm covering, and ones another tutor needs someone for
      var rows = coming(active(), 14).filter(function (r) {
        return who !== 'mine' || r.l.tutor_id === me.id || r.tutor === me.id || (r.cover && r.cover.asked) || (r.shared && isMine(profileOf(r.l.student_id)));
      });
      return '<div class="lessons-head"><h2 class="portal-section-title">Next 14 days</h2>' +
        '<div class="seg" role="tablist" aria-label="Whose lessons">' + [['mine', 'Mine'], ['all', 'Everyone\'s']].map(function (t) {
          return '<button type="button" role="tab" data-who="' + t[0] + '" aria-selected="' + (who === t[0]) + '">' + t[1] + '</button>'; }).join('') + '</div></div>' +
        (rows.length ? '<ul class="lesson-list">' + rows.map(function (r) {
          var l = r.l;
          var right = r.cancel ? '<span class="chip-status">Cancelled</span>'
            : '<div class="lesson-row-acts">' + joinHtml(l) + moreMenu(nameOfP(l.student_id) + ', ' + dayLabel(r.key), [(r.live ? '' : '<button type="button" class="text-button" data-cancel-open data-lesson="' + esc(l.id) + '" data-date="' + r.key +
              '" data-starts="' + esc(Pay.ukMoment(r.key, r.start)) + '">Cancel this lesson</button>'),
              (staffList().length > 1 ? '<button type="button" class="text-button" data-swap="' + esc(l.id + '|' + r.key) + '" aria-expanded="' + (swap === l.id + '|' + r.key) + '">Change tutor</button>' : '')]) + '</div>';
          return '<li class="lesson-row' + (r.live ? ' is-live' : '') + (r.cancel ? ' is-cancelled' : '') + '"><div class="lesson-when"><strong>' + (r.live ? 'Now' : esc(dayLabel(r.key, true))) + '</strong><span>' +
            esc(clock(r.start)) + ' to ' + esc(clock(r.start + l.minutes)) + '</span></div>' +
            '<div class="lesson-who"><strong>' + esc(nameOfP(l.student_id)) + '</strong><span class="portal-muted portal-small">' + esc(l.subject || 'Maths') +
            (r.shared ? ' &middot; ' + (r.open ? esc(teamNames(profileOf(l.student_id), ' or ')) : r.tutor === me.id ? 'you\'re teaching' : esc(firstName(nameOfP(r.tutor))) + ' is teaching') : r.tutor !== l.tutor_id ? ' &middot; ' + (r.tutor === me.id ? 'you\'re covering for ' + esc(firstName(nameOfP(l.tutor_id))) : esc(firstName(nameOfP(r.tutor))) + ' is covering') : who === 'all' ? ' &middot; ' + esc(nameOfP(l.tutor_id)) : '') + '</span></div>' + right +
            (r.cancel ? '' : coverHtml(r)) + '</li>';
        }).join('') + '</ul>' : '<p class="empty">' + (who === 'mine' ? 'No lessons of yours in the next 14 days.' : 'No lessons in the next 14 days.') + '</p>');
    }

    function formHtml(l) {
      var studs = students(), tutors = staffList();
      var now = ukNow();
      var opt = function (v, label, sel) { return '<option value="' + esc(v) + '"' + (sel ? ' selected' : '') + '>' + esc(label) + '</option>'; };
      var key = l ? 'edit-' + l.id : 'new';
      return ('<form class="lesson-form" data-id="' + (l ? esc(l.id) : '') + '"><div class="field-row">' +
        '<div class="field"><label for="lf-student-' + key + '">Student</label><select id="lf-student-' + key + '" name="student" required' + (l ? ' disabled' : '') + '><option value="">Choose…</option>' +
          studs.map(function (p) { return opt(p.id, p.full_name || p.email, l && l.student_id === p.id); }).join('') + '</select></div>' +
        '<div class="field"><label for="lf-subject-' + key + '">Subject</label><select id="lf-subject-' + key + '" name="subject">' +
          SUBJECTS.map(function (x) { return opt(x.name, x.name, l ? l.subject === x.name : x === areaSubjects()[0]); }).join('') + '</select></div></div>' +
        '<div class="field-row"><div class="field"><label for="lf-day-' + key + '">Day</label><select id="lf-day-' + key + '" name="day">' +
          ORDER.map(function (d) { return opt(d, DAYS[d], l ? l.weekday === d : d === 3); }).join('') + '</select></div>' +
        '<div class="field"><label for="lf-time-' + key + '">Time (UK)</label><input id="lf-time-' + key + '" name="time" type="time" step="900" required value="' + (l ? esc(String(l.start_time).slice(0, 5)) : '17:00') + '"></div></div>' +
        '<div class="field-row"><div class="field"><label for="lf-len-' + key + '">Length</label><select id="lf-len-' + key + '" name="minutes">' +
          [45, 60, 90, 120].map(function (m) { return opt(m, lengthText(m), l ? l.minutes === m : m === 60); }).join('') + '</select></div>' +
        '<div class="field"><label for="lf-tutor-' + key + '">Tutor</label><select id="lf-tutor-' + key + '" name="tutor">' +
          tutors.map(function (t) { return opt(t.id, t.full_name || t.email, l ? l.tutor_id === t.id : t.id === me.id); }).join('') + '</select></div></div>' +
        '<div class="field"><label for="lf-from-' + key + '">First lesson on or after</label><input id="lf-from-' + key + '" name="from" type="date" required min="' + (l ? '' : now.key) + '" value="' + esc(l ? l.starts_on : now.key) + '"></div>' +
        '<label class="toggle"><input type="checkbox" name="free"' + (l && l.free_until ? ' checked' : '') + '><span><strong>First lesson is free</strong>' +
          '<span class="portal-muted portal-small">' + (l && l.free_until ? 'Free up to ' + esc(formatDate(l.free_until)) + '. ' : '') + 'For a trial lesson. It shows as free and is never charged.</span></span></label>' +
        '<div class="lesson-form-actions"><button class="btn btn-small" type="submit">' + (l ? 'Save changes' : 'Add weekly lesson') + '</button>' +
          (l ? '<button type="button" class="text-button" data-cancel-edit>Cancel</button>' : '') + '</div>' +
        '<p class="portal-muted portal-small">' + (l ? 'Everyone gets an updated invitation. The Meet link stays the same.' : 'The student' + ' (and their parent, if you\'ve added one) get a weekly calendar invitation with the Meet link.') + '</p>' +
        '<p class="form-status" role="status" aria-live="polite"></p></form>').replace(/id="(lf-[^"]+)"/g, 'id="$1" data-keep="$1"');
    }

    function allHtml() {
      var list = active().slice().sort(function (a, b) {
        return ORDER.indexOf(a.weekday) - ORDER.indexOf(b.weekday) || toMins(a.start_time) - toMins(b.start_time);
      });
      var ended = (D.lessons || []).filter(function (l) { return l.status === 'ended'; });
      return (list.length ? '<ul class="lesson-list">' + list.map(function (l) {
          if (editing === l.id) return '<li class="lesson-card is-editing"><h3>' + esc(nameOfP(l.student_id)) + '</h3>' + formHtml(l) + '</li>';
          var s = toMins(l.start_time);
          return '<li class="lesson-row lesson-card" data-id="' + esc(l.id) + '"><div class="lesson-when"><strong>' + DAYS[l.weekday] + 's</strong><span>' + esc(clock(s)) + ' to ' + esc(clock(s + l.minutes)) + '</span></div>' +
            '<div class="lesson-who"><strong>' + esc(nameOfP(l.student_id)) + '</strong><span class="portal-muted portal-small">' + esc(l.subject || 'Maths') + ' with ' + esc(teamOf(profileOf(l.student_id)).length > 1 ? teamNames(profileOf(l.student_id), ' or ') : l.tutor_id === me.id ? 'you' : nameOfP(l.tutor_id)) +
              (l.starts_on > ukNow().key ? ' &middot; from ' + esc(formatDate(l.starts_on)) : '') + '</span></div>' +
            '<div class="lesson-row-acts">' + (l.meet_link ? '' : joinHtml(l)) + moreMenu(nameOfP(l.student_id) + ', ' + DAYS[l.weekday] + 's', [
              l.meet_link ? '<a class="text-button" href="' + esc(hostLink(l)) + '" target="_blank" rel="noopener">Open Google Meet</a>' : '',
              '<button type="button" class="text-button" data-edit="' + esc(l.id) + '">Change</button>',
              '<button type="button" class="text-button res-delete" data-end="' + esc(l.id) + '">Stop lessons</button>']) + '</div></li>';
        }).join('') + '</ul>' : '<p class="empty">No weekly lessons yet. Add the first one below.</p>') +
        (ended.length ? fold('lessons-ended', 'Stopped', plural(ended.length, 'weekly lesson') + ' no longer running', '<ul class="lesson-ended">' +
          ended.map(function (l) { return '<li>' + esc(nameOfP(l.student_id)) + ', ' + DAYS[l.weekday] + 's ' + esc(clock(toMins(l.start_time))) + ' with ' + esc(nameOfP(l.tutor_id)) +
            (l.ended_on ? ' <span class="portal-muted portal-small">(stopped ' + esc(formatDate(l.ended_on)) + ')</span>' : '') + ' <button type="button" class="text-button" data-restart="' + esc(l.id) + '">Start again</button></li>'; }).join('') +
          '</ul>') : '');
    }

    // What needs doing comes first, then the week ahead. Everything else is folded underneath.
    // The Google set-up only sits at the top when there's something to do about it.
    function render(r) {
      root = r;
      var m = D.meet || {}, mine = (m.hosts || {})[me.id], own = myGoogleHtml();
      var allOk = m.connected && !m.error && m.can_open && !m.open_error && !(flash && flash[2]);
      var ownOk = !own || (mine && !mine.error && mine.can_open);
      var top = (allOk ? '' : googleHtml()) + (ownOk ? '' : own), tucked = (allOk ? googleHtml() : '') + (ownOk ? own : '');
      var waiting = me.role === 'admin' && allOk ? staffList().filter(function (p) { return p.id !== m.by && !(m.hosts || {})[p.id]; }).map(function (p) { return firstName(p.full_name || p.email); }) : [];
      root.innerHTML = top + Pay.registerHtml(who, 'asks') +
        '<section class="lessons-coming" data-coming>' + comingHtml() + '</section><div class="folds">' +
        Pay.registerHtml(who, 'record') +
        fold('lessons-all', 'Weekly lessons', active().length ? plural(active().length, 'lesson') + ' every week. Change or stop one here' : 'None yet', '<div data-all>' + allHtml() + '</div>') +
        fold('lessons-add', 'Add a weekly lesson', 'Choose a student, day and time', '<div class="form">' + formHtml(null) + '</div>', !active().length) +
        (tucked ? fold('lessons-google', 'Google Meet', '<span class="dot-ok" aria-hidden="true"></span>Connected' + (waiting.length ? '. ' + esc(waiting.join(' and ')) + ' still need' + (waiting.length > 1 ? '' : 's') + ' to connect a Google account' : ''), tucked, !!flash) : '') + '</div>';
      flash = null;
    }
    function again() { keepState(root, function () { render(root); }, true); }
    function redrawAll() { var box = root.querySelector('[data-all]'); keepState(box, function () { box.innerHTML = allHtml(); }, true); }

    function setFlash(result) {
      var m = { connected: ['Google is connected. Meet links will be added within a couple of minutes.', 'success'],
        mine: ['Your Google account is connected. Your lessons move to it within a couple of minutes, with you as the host.', 'success'],
        'mine-noopen': ['Your Google account is connected, but Google didn\'t get the Meet permission. Press "Connect again" and tick every box.', 'error'],
        noopen: ['Google is connected, but people may still have to be let in. Press "Let everyone straight in" and tick the Google Meet box when Google asks.', 'error'],
        cancelled: ['Google wasn\'t connected: the sign-in was cancelled.', 'error'],
        norefresh: ['Google didn\'t give lasting access. Try again, and tick the calendar box when Google asks.', 'error'],
        noscope: ['Google didn\'t give calendar access. Try again, and tick the box that lets Prime Maths Tutoring see and edit events.', 'error'],
        error: ['Google wasn\'t connected. Please try again.', 'error'] }[result];
      flash = m ? m.concat(true) : null;   // true: just back from Google, so show it at the top
    }

    function meetCall(action) {
      return client.functions.invoke('google-meet', { body: { action: action } }).then(function (res) {
        if (res.error) {
          return (res.error.context && res.error.context.json ? res.error.context.json() : Promise.resolve({})).catch(function () { return {}; })
            .then(function (b) { throw new Error((b && b.error) || 'Something went wrong. Please try again.'); });
        }
        return res.data;
      });
    }
    function reloadMeet() {
      return Promise.all([client.from('lessons').select('*').order('created_at', { ascending: true }), client.rpc('google_meet_status')])
        .then(function (r) { D.lessons = check(r[0]); D.meet = r[1].data || { connected: false }; });
    }

    document.addEventListener('click', function (e) {
      if (!root || !root.contains(e.target)) return;
      var w = e.target.closest('[data-who]');
      if (w) { who = w.dataset.who; root.querySelector('[data-coming]').innerHTML = comingHtml(); return; }
      var sw = e.target.closest('[data-swap]');
      if (sw) { swap = swap === sw.dataset.swap ? null : sw.dataset.swap; root.querySelector('[data-coming]').innerHTML = comingHtml(); return; }
      var cd = e.target.closest('[data-cover-do]');
      if (cd) { coverDo(cd); return; }
      var mb = e.target.closest('[data-meet]');
      if (mb) {
        var action = mb.dataset.meet;
        if (action === 'disconnect' && !confirm('Disconnect Google? New lessons and intro calls won\'t get Meet links until it\'s connected again. Existing links keep working.')) return;
        mb.disabled = true;
        meetCall(action).then(function (data) {
          if (action === 'connect' || action === 'connect-mine') { location.href = data.url; return; }
          flash = action === 'sync' ? [data && data.errors && data.errors.length ? 'Some updates failed: ' + data.errors[0] : 'Up to date.', data && data.errors && data.errors.length ? 'error' : 'success'] : ['Google disconnected.', 'success'];
          return reloadMeet().then(function () { again(); if (action === 'disconnect') root.scrollIntoView({ block: 'start' }); });
        }).catch(function (err) { mb.disabled = false; flash = [err.message, 'error']; again(); });
        return;
      }
      var ed = e.target.closest('[data-edit]');
      if (ed) { editing = ed.dataset.edit; redrawAll(); return; }
      if (e.target.closest('[data-cancel-edit]')) { editing = null; redrawAll(); return; }
      var en = e.target.closest('[data-end]');
      if (en) {
        if (!confirm('Stop these weekly lessons? Future lessons come off everyone\'s calendar. Past ones stay.')) return;
        client.from('lessons').update({ status: 'ended', ended_on: ukNow().key }).eq('id', en.dataset.end).then(check)
          .then(reloadMeet).then(function () { again(); }).catch(function (err) { alert(friendly(err)); });
        return;
      }
      var rs = e.target.closest('[data-restart]');
      if (rs) {
        client.from('lessons').update({ status: 'active', ended_on: null, starts_on: ukNow().key }).eq('id', rs.dataset.restart).then(check)
          .then(reloadMeet).then(function () { again(); }).catch(function (err) { alert(friendly(err)); });
      }
    });

    document.addEventListener('submit', function (e) {
      var form = e.target;
      if (!root || !root.contains(form) || !form.classList.contains('lesson-form')) return;
      e.preventDefault();
      var f = form.elements, id = form.dataset.id;
      var row = { subject: f.subject.value, weekday: +f.day.value, start_time: f.time.value, minutes: +f.minutes.value, tutor_id: f.tutor.value, starts_on: f.from.value };
      if (!id && !f.student.value) return say(form, 'Choose a student.', 'error');
      if (!row.start_time || !row.starts_on) return say(form, 'Add a time and a first date.', 'error');
      // "First lesson is free": everything up to the first lesson date is free. Keep an earlier choice as it was.
      var old = id ? by(D.lessons || [], 'id', id)[0] : null;
      if (!f.free.checked) row.free_until = null;
      else if (old && old.free_until) row.free_until = old.free_until;
      else {
        var fd = new Date(row.starts_on + 'T12:00:00Z');
        while (fd.getUTCDay() !== row.weekday) fd.setUTCDate(fd.getUTCDate() + 1);
        row.free_until = fd.toISOString().slice(0, 10);
      }
      var clash = active().some(function (l) {
        return l.id !== id && l.tutor_id === row.tutor_id && l.weekday === row.weekday &&
          toMins(l.start_time) < toMins(row.start_time) + row.minutes && toMins(row.start_time) < toMins(l.start_time) + l.minutes;
      });
      if (clash && !confirm('That tutor already has a lesson at that time. Add this one anyway?')) return;
      say(form, 'Saving…');
      var job = id ? client.from('lessons').update(row).eq('id', id)
        : client.from('lessons').insert(Object.assign(row, { student_id: f.student.value }));
      job.then(check).then(function () { editing = null; return reloadMeet(); })
        .then(function () { again(); })
        .catch(function (err) { say(form, friendly(err), 'error'); });
    });

    // Whose Google still needs connecting, as a line for the Today page
    function googleToDo() {
      var m = D.meet || {}, mine = (m.hosts || {})[me.id];
      if (m.error && me.role === 'admin') return ['Google Meet needs reconnecting', 'New lessons won\'t get a Meet link until it is', 'Reconnect'];
      if (!m.connected || (m.by === me.id && !mine)) return null;
      if (!mine) return ['Connect your Google account', 'So you\'re the host of your own lessons', 'Connect'];
      return mine.error ? ['Your Google account needs reconnecting', 'So changes to your lessons reach Google', 'Reconnect'] : null;
    }

    return { render: render, setFlash: setFlash, hostLink: hostLink, coming: coming, clock: clock, dayLabel: dayLabel, toMins: toMins, lengthText: lengthText,
      joinHtml: joinHtml, googleToDo: googleToDo, today: function (n) { return addDays(ukNow().key, n || 0); } };
  })();

  // --- Intro calls (tutors) ---------------------------------------------------------------------------
  // Booked intro calls, plus each tutor's own hours: a weekly pattern, and a week grid to close or add single slots.
  // Everything is in UK time, which is what families see on the booking page.

  // ---- Past papers: tick them off, add the score, see what's left and how long until each exam ----
  // Students have it as a tab. Tutors have the same thing on each student's card, and can fill it in for them.
  // The papers and the exam dates come from papers.js.
  var Papers = (function () {
    var open = '';      // the paper being filled in: 'student|course|jun24-1'
    var choosing = '';  // the exam being added or changed: 'student|' or 'student|course'
    var shown = {};     // students whose papers a tutor has opened
    var more = {};      // which folded lists of papers are open: 'student|course|done' or 'student|course|later'
    var touched = {};   // sets opened on this visit, so one doesn't jump away as it's finished
    function ready() { return !!(D && D.plans && window.PAPERS && courses().length); }
    // Only this half's courses, so maths and science papers never mix
    function courses() { return window.PAPERS.courses.filter(function (c) { return areaOfText(c.group) === area; }); }
    function courseOf(id) { return by(courses(), 'id', id)[0]; }
    function title(c) { return c.name + ', ' + c.board; }
    function boardName(c) { return c.board.split(' ')[0]; }
    function plansOf(sid) {
      return D.plans.filter(function (x) { return x.student_id === sid && courseOf(x.course); })
        .sort(function (a, b) { return courses().indexOf(courseOf(a.course)) - courses().indexOf(courseOf(b.course)); });
    }
    function sittingName(s) { return (s.slice(5) === '11' ? 'November ' : 'Summer ') + s.slice(0, 4); }
    // This summer (until it's over) and the next few. GCSEs can be retaken in November.
    function sittings(c, now) {
      var today = localDay(new Date()), y = +today.slice(0, 4), out = [];
      for (var i = 0; i < 5; i++) ['06', '11'].forEach(function (m) {
        var s = (y + i) + '-' + m;
        if ((m === '06' || c.group === 'GCSE Maths') && today <= s + '-30') out.push(s);
      });
      if (now && out.indexOf(now) < 0) out.unshift(now);
      return out;
    }
    function tally(sid, c) {
      var t = { all: c.series.length * c.papers.length, done: 0, score: 0, marks: 0, rows: {} };
      D.papers.forEach(function (x) {
        if (x.student_id !== sid || x.course !== c.id) return;
        t.rows[x.paper] = x;
        t.done += 1;
        if (x.score != null) { t.score += x.score; t.marks += x.out_of; }
      });
      t.average = t.marks ? Math.round(t.score / t.marks * 100) : null;
      return t;
    }
    function awayText(n) { return n > 1 ? plural(n, 'day') : n === 1 ? 'Tomorrow' : n === 0 ? 'Today' : 'Done'; }

    function datesHtml(c, sitting) {
      var dates = c.dates[sitting];
      if (!dates) return '<p class="portal-muted">' + (localDay(new Date()) > sitting + '-30' ? 'These exams have finished.'
        : esc(boardName(c)) + ' hasn\'t published its ' + esc(sittingName(sitting).replace('S', 's')) + ' dates yet. They\'ll show here when it does.') + '</p>';
      return '<ul class="exam-dates">' + dates.map(function (d, i) {
        var n = daysUntil(d.slice(0, 10));
        var about = c.papers.filter(function (x) { return x.exam === i + 1; }).map(function (x) { return x.about; }).join(' and ');
        return '<li' + (n < 0 ? ' class="is-over"' : '') + '><strong class="exam-days">' + awayText(n) + '</strong><span>' + esc(c.exams[i]) + ' <span class="portal-muted">' + esc(about) + '</span></span>' +
          '<span class="portal-muted portal-small">' + esc(formatDate(d.slice(0, 10))) + ', ' + (d.slice(11) === 'am' ? 'morning' : 'afternoon') + '</span></li>';
      }).join('') + '</ul>';
    }

    function paperForm(sid, c, s, x, row) {
      var id = 'pp-' + esc(sid + '-' + c.id + '-' + s.id + '-' + x.id);
      return '<form class="form paper-form" data-course="' + esc(c.id) + '" data-paper="' + esc(s.id + '-' + x.id) + '" novalidate>' +
        '<p><strong>' + esc(s.name) + ', ' + esc(x.name) + '</strong> <span class="portal-muted">' + esc(x.about) + '</span></p>' +
        '<div class="field-row"><div class="field"><label for="' + id + '-s">Score out of ' + x.marks + ' <span class="optional">Optional</span></label>' +
          '<input id="' + id + '-s" name="score" inputmode="numeric" autocomplete="off" maxlength="3" data-keep="' + id + '-s" value="' + (row && row.score != null ? row.score : '') + '"></div>' +
        '<div class="field"><label for="' + id + '-d">Done on</label>' +
          '<input id="' + id + '-d" name="done_on" type="date" max="' + localDay(new Date()) + '" data-keep="' + id + '-d" value="' + esc(row ? row.done_on : localDay(new Date())) + '"></div></div>' +
        '<div class="paper-acts"><button class="btn btn-small" type="submit">' + (row ? 'Save' : 'Tick it off') + '</button>' +
          '<button type="button" class="text-button" data-paper-close>Cancel</button>' +
          (row ? '<button type="button" class="text-button" data-paper-undo>Not done yet</button>' : '') + '</div>' +
        '<p class="form-status" role="status" aria-live="polite"></p></form>';
    }

    function seriesRow(sid, c, s, t) {
      var form = '';
      var cells = c.papers.map(function (x) {
        var key = s.id + '-' + x.id, row = t.rows[key], isOpen = open === [sid, c.id, key].join('|');
        if (isOpen) form = paperForm(sid, c, s, x, row);
        var says = !row ? 'to do' : row.score == null ? 'done' : row.score + ' out of ' + row.out_of;
        return '<button type="button" class="paper-cell' + (row ? ' is-done' : '') + '" data-paper-open="' + esc(key) + '" data-course="' + esc(c.id) + '" aria-expanded="' + isOpen + '" aria-label="' + esc(s.name + ', ' + x.name + ': ' + says) + '">' +
          '<span class="paper-tick" aria-hidden="true">' + (row ? '&#10003;' : '') + '</span><span>' + esc(x.name) + '</span>' +
          (row && row.score != null ? '<strong>' + row.score + '/' + row.out_of + '</strong>' : '') + '</button>';
      }).join('');
      return '<li class="paper-row"><p>' + esc(s.name) + '</p><div class="paper-cells is-' + c.papers.length + '">' + cells + '</div>' + form + '</li>';
    }

    function chooser(sid, plan) {
      var c = plan && courseOf(plan.course), taken = plansOf(sid).map(function (x) { return x.course; }), id = esc('ex-' + sid + '-' + (plan ? plan.course : 'new'));
      var groups = courses().map(function (x) { return x.group; }).filter(function (g, i, a) { return a.indexOf(g) === i; });
      var sitOptions = function (list, now) { return list.map(function (s) { return '<option value="' + s + '"' + (s === now ? ' selected' : '') + '>' + sittingName(s) + '</option>'; }).join(''); };
      return '<form class="form exam-form" data-course="' + esc(plan ? plan.course : '') + '" novalidate><div class="field-row">' +
        (plan ? '' : '<div class="field"><label for="' + id + '-c">Exam</label><select id="' + id + '-c" name="course" data-keep="' + id + '-c"><option value="">Choose&hellip;</option>' + groups.map(function (g) {
          return '<optgroup label="' + esc(g) + '">' + courses().filter(function (x) { return x.group === g && taken.indexOf(x.id) < 0; }).map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(title(x)) + '</option>'; }).join('') + '</optgroup>'; }).join('') + '</select></div>') +
        '<div class="field"><label for="' + id + '-s">When</label><select id="' + id + '-s" name="sitting" data-keep="' + id + '-s">' + sitOptions(sittings(c || courses()[0], plan && plan.sitting), plan && plan.sitting) + '</select></div></div>' +
        '<div class="paper-acts"><button class="btn btn-small" type="submit">Save</button>' +
          (plan || taken.length ? '<button type="button" class="text-button" data-exam-close>Cancel</button>' : '') +
          (plan ? '<button type="button" class="text-button" data-exam-remove>Take this exam off</button>' : '') + '</div>' +
        '<p class="form-status" role="status" aria-live="polite"></p></form>';
    }

    function courseHtml(sid, plan) {
      var c = courseOf(plan.course), t = tally(sid, c), left = t.all - t.done, changing = choosing === sid + '|' + c.id;
      return '<section class="hw-card papers-card"><header><div><h3>' + esc(title(c)) + '</h3><p class="portal-muted portal-small">' + esc(sittingName(plan.sitting)) + '</p></div>' +
        (changing ? '' : '<button type="button" class="text-button" data-exam-change="' + esc(c.id) + '">Change</button>') + '</header>' +
        (changing ? chooser(sid, plan) : '') + datesHtml(c, plan.sitting) +
        '<div class="papers-sum"><p><strong>' + t.done + ' of ' + t.all + ' papers done</strong>' + (left ? ', ' + left + ' left' : '. That\'s all of them.') + (t.average != null ? ' &middot; average ' + t.average + '%' : '') + '</p>' +
        '<div class="papers-bar" aria-hidden="true"><span style="width:' + (t.done / t.all * 100).toFixed(1) + '%"></span></div></div>' +
        '<p class="portal-muted portal-small">Work from the top down, and keep the newest two sets for timed mocks close to the exam. Tap a paper to tick it off. ' +
          '<a href="' + esc(c.link) + '" target="_blank" rel="noopener">Find the papers on ' + esc(boardName(c)) + '\'s website</a>.</p>' +
        listsHtml(sid, c, t) + '</section>';
    }
    // The next few sets to do are on show. Finished ones and the rest are folded.
    var NEXT = 4;
    function listsHtml(sid, c, t) {
      var id = sid + '|' + c.id + '|', next = [], done = [], later = [];
      c.series.forEach(function (s) {
        var full = c.papers.every(function (x) { return t.rows[s.id + '-' + x.id]; });
        if (full && !touched[id + s.id]) done.push(s);
        else if (next.length < NEXT || touched[id + s.id]) next.push(s);
        else later.push(s);
      });
      if (later.length === 1) next.push(later.pop());
      var ul = function (list) { return '<ul class="paper-list">' + list.map(function (s) { return seriesRow(sid, c, s, t); }).join('') + '</ul>'; };
      var part = function (key, title, list) {
        return list.length ? '<details class="fold" data-papers-more="' + esc(id + key) + '"' + (more[id + key] ? ' open' : '') + '>' +
          sum(title, plural(list.length, 'set') + ', ' + esc(list[0].name) + (list.length > 1 ? ' to ' + esc(list[list.length - 1].name) : '')) + '<div class="fold-body">' + ul(list) + '</div></details>' : '';
      };
      return part('done', 'Finished', done) + (next.length ? ul(next) : '') + part('later', 'More papers', later);
    }

    function html(sid) {
      if (!ready()) return '<p class="empty">Past papers will appear here soon.</p>';
      var plans = plansOf(sid), who = sid === me.id && !staff ? '' : firstName(nameOf(sid));
      if (!plans.length) return '<section class="hw-card papers-card"><h3>' + (who ? 'Which exam is ' + esc(who) + ' taking?' : 'Which exam are you taking?') + '</h3>' +
        '<p class="portal-muted">Pick it once to see every past paper, the ones already done, and how long there is until each exam.</p>' + chooser(sid, null) + '</section>';
      return plans.map(function (x) { return courseHtml(sid, x); }).join('') +
        (choosing === sid + '|' ? '<section class="hw-card papers-card"><h3>Add another exam</h3>' + chooser(sid, null) + '</section>'
          : '<p><button type="button" class="text-button" data-exam-add>Add another exam</button></p>');
    }
    function box(sid) { return '<div class="stack papers-box" data-papers-for="' + esc(sid) + '">' + html(sid) + '</div>'; }
    function sumText(sid) {
      return plansOf(sid).map(function (x) {
        var c = courseOf(x.course), t = tally(sid, c), next = (c.dates[x.sitting] || []).map(function (d) { return daysUntil(d.slice(0, 10)); }).filter(function (n) { return n >= 0; })[0];
        return t.done + ' of ' + t.all + ' done' + (next === undefined ? '' : next === 0 ? ', exam today' : ', next exam in ' + plural(next, 'day'));
      }).join(' · ') || 'No exam chosen yet';
    }
    // On a student's card. The papers are only written out once it's opened, as there can be a lot of students.
    function cardHtml(sid) {
      if (!ready()) return '';
      return '<details class="papers-details" data-keep="papers-' + esc(sid) + '" data-papers-card="' + esc(sid) + '"' + (shown[sid] ? ' open' : '') + '>' + sum('Past papers', esc(sumText(sid))) + '' +
        '<div data-papers-slot>' + (shown[sid] ? box(sid) : '') + '</div></details>';
    }

    // --- What happens when things are pressed ---
    function draw(sid) {
      document.querySelectorAll('[data-papers-for]').forEach(function (b) { if (b.dataset.papersFor === sid && !b.closest('.preview-overlay')) b.innerHTML = html(sid); });
      document.querySelectorAll('[data-papers-card]').forEach(function (d) { if (d.dataset.papersCard === sid) d.querySelector('.sum-sub').textContent = sumText(sid); });
    }
    function find(sid, selector) { var b = document.querySelector('[data-papers-for="' + sid + '"]'); return b && b.querySelector(selector); }
    function put(list, row, keys) {
      var at = list.findIndex(function (x) { return keys.every(function (k) { return x[k] === row[k]; }); });
      if (at < 0) list.push(row); else list[at] = row;
    }
    function drop(name, match) { D[name] = D[name].filter(function (x) { return !Object.keys(match).every(function (k) { return x[k] === match[k]; }); }); }

    document.addEventListener('toggle', function (e) {
      var d = e.target, sid = d.dataset && d.dataset.papersCard;
      if (d.dataset && d.dataset.papersMore) more[d.dataset.papersMore] = d.open;
      if (!sid) return;
      shown[sid] = d.open;
      var slot = d.querySelector('[data-papers-slot]');
      if (!d.open) slot.innerHTML = ''; else if (!slot.firstChild) slot.innerHTML = box(sid);
    }, true);

    document.addEventListener('click', function (e) {
      var b = e.target.closest('button'), root = b && b.closest('[data-papers-for]');
      if (!root || root.closest('.preview-overlay')) return;
      var sid = root.dataset.papersFor, form = b.closest('form');
      if (b.dataset.paperOpen) {
        var key = [sid, b.dataset.course, b.dataset.paperOpen].join('|'), again = open === key, cell = '[data-paper-open="' + b.dataset.paperOpen + '"][data-course="' + b.dataset.course + '"]';
        open = again ? '' : key;
        if (!b.closest('[data-papers-more]')) touched[[sid, b.dataset.course, b.dataset.paperOpen.split('-')[0]].join('|')] = true;
        draw(sid);
        var f = find(sid, again ? cell : '.paper-form input[name="score"]');
        if (f) f.focus();
      } else if (b.hasAttribute('data-paper-close')) {
        open = ''; draw(sid);
        var back = find(sid, '[data-paper-open="' + form.dataset.paper + '"][data-course="' + form.dataset.course + '"]');
        if (back) back.focus();
      } else if (b.hasAttribute('data-paper-undo')) {
        var gone = { student_id: sid, course: form.dataset.course, paper: form.dataset.paper };
        busy(form, true); say(form, 'Saving…');
        client.from('paper_scores').delete().eq('student_id', sid).eq('course', gone.course).eq('paper', gone.paper).then(check).then(function () { drop('papers', gone); open = ''; draw(sid); })
          .catch(function (err) { busy(form, false); say(form, friendly(err), 'error'); });
      } else if (b.hasAttribute('data-exam-add')) { choosing = sid + '|'; draw(sid); var s = find(sid, '.exam-form select[name="course"]'); if (s) s.focus(); }
      else if (b.dataset.examChange) { choosing = sid + '|' + b.dataset.examChange; draw(sid); var w = find(sid, '.exam-form select'); if (w) w.focus(); }
      else if (b.hasAttribute('data-exam-close')) { choosing = ''; draw(sid); }
      else if (b.hasAttribute('data-exam-remove')) {
        if (!confirm('Take this exam off? The scores are kept, so they come back if you add it again.')) return;
        var off = { student_id: sid, course: form.dataset.course };
        busy(form, true); say(form, 'Saving…');
        client.from('exam_plans').delete().eq('student_id', sid).eq('course', off.course).then(check).then(function () { drop('plans', off); choosing = ''; open = ''; draw(sid); })
          .catch(function (err) { busy(form, false); say(form, friendly(err), 'error'); });
      }
    });

    // The November choice is only for GCSEs, so the list of dates follows the exam
    document.addEventListener('change', function (e) {
      if (!e.target.matches('.exam-form select[name="course"]')) return;
      var sel = e.target.form.elements.sitting, was = sel.value, c = courseOf(e.target.value) || courses()[0];
      sel.innerHTML = sittings(c).map(function (s) { return '<option value="' + s + '"' + (s === was ? ' selected' : '') + '>' + sittingName(s) + '</option>'; }).join('');
    });

    document.addEventListener('submit', function (e) {
      var form = e.target, root = form.closest && form.closest('[data-papers-for]');
      if (!root) return;
      e.preventDefault();
      var sid = root.dataset.papersFor, row, table, onConflict;
      if (form.classList.contains('exam-form')) {
        var course = form.dataset.course || form.elements.course.value;
        if (!course) return say(form, 'Choose an exam.', 'error');
        table = 'exam_plans'; onConflict = 'student_id,course';
        row = { student_id: sid, course: course, sitting: form.elements.sitting.value };
      } else {
        var c = courseOf(form.dataset.course), marks = c.papers.filter(function (x) { return form.dataset.paper.split('-')[1] === x.id; })[0].marks;
        var typed = form.elements.score.value.trim(), on = form.elements.done_on.value;
        if (typed && (!/^\d+$/.test(typed) || +typed > marks)) return say(form, 'The score should be a whole number from 0 to ' + marks + '.', 'error');
        if (!on || on > localDay(new Date())) return say(form, on ? 'That date hasn\'t happened yet.' : 'Add the date it was done.', 'error');
        table = 'paper_scores'; onConflict = 'student_id,course,paper';
        row = { student_id: sid, course: c.id, paper: form.dataset.paper, done_on: on, score: typed ? +typed : null, out_of: marks };
      }
      busy(form, true); say(form, 'Saving…');
      client.from(table).upsert(row, { onConflict: onConflict }).select().single().then(check).then(function (saved) {
        put(table === 'exam_plans' ? D.plans : D.papers, saved, onConflict.split(','));
        open = ''; choosing = '';
        draw(sid);
        var cell = row.paper && find(sid, '[data-paper-open="' + row.paper + '"][data-course="' + row.course + '"]');
        if (cell) cell.focus();
      }).catch(function (err) { busy(form, false); say(form, friendly(err), 'error'); });
    });
    return { ready: ready, box: box, cardHtml: cardHtml, sumText: sumText };
  })();

  // ---- Today: the first page you see. The next lesson, what needs doing, and the week ahead ----
  var Today = (function () {
    // One thing to do. The button opens the exact place to do it. `go` is what goTo() takes; the text is already escaped.
    function row(title, sub, label, go) {
      return '<li class="do-row"><div class="do-text"><strong>' + title + '</strong>' + (sub ? '<span>' + sub + '</span>' : '') + '</div>' +
        '<button type="button" class="btn btn-small btn-ghost" data-do="' + esc(JSON.stringify(go)) + '">' + label + '<span class="visually-hidden">: ' + title + '</span></button></li>';
    }
    function list(rows, empty) { return rows.length ? '<ul class="do-list">' + rows.join('') + '</ul>' : '<p class="empty">' + empty + '</p>'; }
    function section(title, body) { return '<section class="today-part"><h2 class="portal-section-title">' + title + '</h2>' + body + '</section>'; }
    // The first few, then one line for the rest
    function some(all, max, draw, rest) {
      var shown = all.length > max + 1 ? max : all.length;
      return all.slice(0, shown).map(draw).concat(all.length > shown ? [rest(all.length - shown)] : []);
    }
    function near(key) { return key === Lessons.today() ? 'today' : key === Lessons.today(1) ? 'tomorrow' : Lessons.dayLabel(key); }
    function onDay(iso) { var n = daysUntil(localDay(new Date(iso))); return n === 0 ? 'today' : n === -1 ? 'yesterday' : 'on ' + formatDate(iso); }
    function person(id) { return esc(firstName(nameOf(id))); }
    function snippet(m) { return m ? esc((m.body || 'Sent a file').replace(/\s+/g, ' ').slice(0, 80)) : ''; }
    function lastFrom(studentId) {
      return D.messages.filter(function (m) { return m.student_id === studentId && m.sender_id !== me.id; })
        .sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; })[0];
    }

    // --- Tutors ---
    function active() { return (D.lessons || []).filter(function (l) { return l.status === 'active'; }); }
    function teaching(r) { return r.open ? isMine(profileOf(r.l.student_id)) : r.tutor === me.id; }
    function nextLesson(r) {
      if (!r) return '<p class="empty">No lessons in the next 14 days.</p>';
      var l = r.l;
      return '<div class="next-lesson' + (r.live ? ' is-live' : '') + '"><div><p class="next-lesson-label">' + (r.live ? 'Starting now' : 'Next lesson') + '</p>' +
        '<p class="next-lesson-when">' + esc(nameOf(l.student_id)) + ', ' + (r.live ? '' : esc(near(r.key)) + ' at ') + esc(Lessons.clock(r.start)) + '</p>' +
        '<p class="portal-muted">' + esc(l.subject || 'Maths') + ', ' + Lessons.lengthText(l.minutes) +
          (r.open ? ' &middot; ' + esc(teamNames(profileOf(l.student_id), ' or ')) : r.tutor !== l.tutor_id && !r.shared ? ' &middot; covering for ' + person(l.tutor_id) : '') + '</p></div>' +
        '<div class="next-lesson-acts">' + Lessons.joinHtml(l, true) + '</div></div>';
    }
    function staffRows() {
      var out = [], google = Lessons.googleToDo();
      // Lessons and calls another tutor can't make
      Lessons.coming(active(), 14).forEach(function (r) {
        if (r.cover && r.cover.asked && !r.cancel && !teaching(r)) out.push(row(person(r.tutor) + ' can\'t teach ' + person(r.l.student_id) + '. Can you?', esc(Lessons.dayLabel(r.key) + ', ' + Lessons.clock(r.start)), 'Look', { tab: 'lessons' }));
      });
      (D.intros || []).forEach(function (b) {
        if (b.status !== 'booked') return;
        var over = new Date(b.ends_at).getTime() <= Date.now(), name = esc(firstName(b.student_name)), go = { tab: 'intros', open: b.id };
        if (!over && b.needs_cover && b.tutor_id !== me.id) out.push(row(person(b.tutor_id) + ' can\'t make ' + name + '\'s intro call. Can you?', esc(Intros.whenText(b.starts_at)), 'Look', go));
        if (over && b.tutor_id === me.id) out.push(row('How did ' + name + '\'s intro call go?', esc(Intros.whenText(b.starts_at)), 'Update', go));
      });
      out = out.concat(some(Pay.checks().sort(function (a, b) { return a.starts_at < b.starts_at ? -1 : 1; }), 3, function (x) {
        return row(x.cancelled_at ? 'Charge for ' + person(x.student_id) + '\'s cancelled lesson?' : 'Did ' + person(x.student_id) + '\'s lesson happen?', esc(Pay.when(x.starts_at)), 'Answer', { tab: 'lessons' });
      }, function (n) { return row(plural(n, 'more lesson') + ' to confirm', '', 'See all', { tab: 'lessons' }); }));
      out = out.concat(some(toMark().sort(function (a, b) { return a.submitted_at < b.submitted_at ? -1 : 1; }), 3, function (s) {
        return row('Mark ' + person(s.student_id) + '\'s homework', esc(homeworkById(s.homework_id).title) + ', handed in ' + esc(onDay(s.submitted_at)), 'Mark', { tab: 'marking', hw: s.homework_id, student: s.student_id });
      }, function (n) { return row(plural(n, 'more piece') + ' to mark', '', 'See all', { tab: 'marking' }); }));
      out = out.concat(some(students().filter(function (p) { return unreadIn(p.id); }), 3, function (p) {
        return row('New message from ' + person(p.id), snippet(lastFrom(p.id)), 'Reply', { tab: 'messages', student: p.id });
      }, function (n) { return row('New messages from ' + plural(n, 'more student'), '', 'See all', { tab: 'messages' }); }));
      if (google) out.push(row(google[0], google[1], google[2], { tab: 'lessons', open: 'lessons-google' }));
      return out;
    }
    // For the admin: what's holding the business up, worked out from what's in the portal, so nothing has to be ticked off
    function ceoRows() {
      var out = [];
      var failed = (D.sessions || []).filter(function (x) { return x.charge_status === 'failed'; });
      if (failed.length) out.push(row(plural(failed.length, 'payment') + ' didn\'t go through', failed.length === 1 ? person(failed[0].student_id) + ', ' + esc(Pay.when(failed[0].starts_at)) : '', 'Look', { tab: 'lessons', open: 'lessons-register' }));
      (D.sessions || []).filter(function (x) { return x.status === 'to_check' && x.tutor_id !== me.id && Pay.checks().indexOf(x) < 0 && new Date() - new Date(x.starts_at) > 86400000; }).slice(0, 3).forEach(function (x) {
        out.push(row(person(x.tutor_id) + ' hasn\'t confirmed ' + person(x.student_id) + '\'s lesson', esc(Pay.when(x.starts_at)) + '. It isn\'t charged until someone does', 'Look', { tab: 'lessons', open: 'lessons-register' }));
      });
      students().filter(function (p) { return !teamOf(p).length && takesArea(p); }).forEach(function (p) { out.push(row(person(p.id) + ' needs a tutor', '', 'Choose', { tab: 'students', student: p.id })); });
      var DAY = 86400000, soon = Lessons.coming(active(), 35).filter(function (r) { return !r.cancel; });
      students().filter(takesArea).map(function (p) {
        return { p: p, weekly: active().some(function (l) { return l.student_id === p.id; }), next: soon.filter(function (r) { return r.l.student_id === p.id; })[0], seen: by(D.seen || [], 'user_id', p.id)[0] };
      }).sort(function (a, b) { return (a.next ? a.next.key : '9') < (b.next ? b.next.key : '9') ? -1 : 1; }).forEach(function (x) {
        var p = x.p, name = person(p.id), next = x.next ? 'Next lesson ' + esc(near(x.next.key)) : '', card = function (part) { return { tab: 'students', student: p.id, open: part + '-' + p.id }; };
        if (!x.weekly) {
          if (p.tutor_id) out.push(row(name + ' has no weekly lesson yet', D.seen ? (x.seen ? 'Last online ' + esc(onDay(x.seen.seen_at)) : 'Not logged in yet') : '', 'Set up', { tab: 'lessons', open: 'lessons-add' }));
          return;
        }
        if (!p.hourly_rate_pence) out.push(row(name + ' has no price set', next, 'Set price', card('sp')));
        if ((Pay.billingOf(p.id) || {}).status !== 'active') out.push(row(name + '\'s payments aren\'t set up', (next ? next + '. ' : '') + 'Lessons can\'t be charged until this is done', 'Get the link', card('sp')));
        if (D.seen && !x.seen) out.push(row(name + ' hasn\'t logged in yet', next, 'Open', card('sp')));
        // A day after the lesson, still nothing set
        var taught = (D.sessions || []).filter(function (s) { return s.student_id === p.id && s.status === 'happened'; }).sort(function (a, b) { return a.starts_at < b.starts_at ? 1 : -1; })[0];
        var ago = taught ? Date.now() - new Date(taught.starts_at) : 0;
        if (ago > DAY && ago < 14 * DAY && !by(D.assigned, 'student_id', p.id).some(function (a) { var h = by(ALL.homework, 'id', a.homework_id)[0]; return h && h.created_at > taught.starts_at; })) {
          out.push(row('No homework set since ' + name + '\'s last lesson', esc(Pay.when(taught.starts_at)) + (taught.tutor_id === me.id ? '' : ', with ' + person(taught.tutor_id)), taught.tutor_id === me.id ? 'Set it' : 'Look', { tab: 'homework' }));
        }
      });
      return out;
    }
    // Jobs the admin typed in. Soonest date first, then the order they were added. Ticked ones stay for the rest of the day, in case it was a slip.
    function myJobs() {
      return (D.jobs || []).filter(function (j) { return !j.done_at || localDay(new Date(j.done_at)) === localDay(new Date()); })
        .sort(function (a, b) { return !!a.done_at - !!b.done_at || (a.due_on || '9999').localeCompare(b.due_on || '9999') || (a.created_at < b.created_at ? -1 : 1); });
    }
    function jobRow(j) {
      var days = j.due_on ? daysUntil(j.due_on) : null, due = !j.due_on ? '' : days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days < 0 ? 'Was for ' + formatDate(j.due_on) : formatDate(j.due_on);
      return '<li class="do-row job-row' + (j.done_at ? ' is-done' : '') + '"><label class="toggle"><input type="checkbox" data-job="' + esc(j.id) + '"' + (j.done_at ? ' checked' : '') + '><span class="do-text"><strong>' + esc(j.body) + '</strong>' +
        (due && !j.done_at ? '<span' + (days < 0 ? ' class="is-bad"' : '') + '>' + esc(due) + '</span>' : '') + '</span></label></li>';
    }
    function ceoHtml() {
      return list(ceoRows().concat(myJobs().map(jobRow)), 'Nothing needs you right now.') +
        '<form class="job-add" id="job-add" novalidate><div class="field job-add-row"><input name="body" maxlength="300" aria-label="Add your own job" placeholder="Add your own job" autocomplete="off">' +
        '<input name="due" type="date" aria-label="Date, optional" title="Date (optional)"><button class="btn btn-small btn-ghost" type="submit">Add</button></div><p class="form-status" role="status" aria-live="polite"></p></form>';
    }
    // Lessons and intro calls, one line each, with the day written once
    function week(lessons) {
      var last = Lessons.today(14);
      var rows = lessons.map(function (r) {
        return { key: r.key, at: r.start, name: esc(nameOf(r.l.student_id)), what: esc(r.l.subject || 'Maths'), off: !!r.cancel };
      }).concat(Intros.upcoming().filter(function (b) { return b.tutor_id === me.id; }).map(function (b) {
        var m = Intros.ukParts(new Date(b.starts_at));
        return { key: m.key, at: m.mins, name: esc(b.student_name), what: '<button type="button" class="text-button" data-do="' + esc(JSON.stringify({ tab: 'intros', open: b.id })) + '">Intro call</button>' };
      }).filter(function (x) { return x.key < last; }));
      rows.sort(function (a, b) { return a.key === b.key ? a.at - b.at : a.key < b.key ? -1 : 1; });
      return rows.length ? '<ul class="week-list">' + rows.map(function (x, i) {
        var again = i && rows[i - 1].key === x.key;
        return '<li class="' + (again ? 'is-same' : '') + (x.off ? ' is-off' : '') + '"><span class="week-day' + (again ? ' visually-hidden' : '') + '">' + esc(x.key === Lessons.today() ? 'Today' : Lessons.dayLabel(x.key, true)) + '</span>' +
          '<span class="week-time">' + esc(Lessons.clock(x.at)) + '</span><strong>' + x.name + '</strong><span class="week-what">' + (x.off ? 'Cancelled' : x.what) + '</span></li>';
      }).join('') + '</ul>' : '';
    }
    function staffHtml() {
      var mine = Lessons.coming(active(), 14).filter(teaching), diary = week(mine);
      return nextLesson(mine.filter(function (r) { return !r.cancel; })[0]) +
        section('To do', list(staffRows(), 'Nothing to do. You\'re all caught up.')) +
        (me.role === 'admin' ? section('CEO', ceoHtml()) : '') +
        (diary ? section('Next 14 days', diary) : '');
    }

    // --- Students ---
    function studentHtml() {
      var todo = D.homework.filter(function (h) { return !submissionFor(h.id, me.id); })
        .sort(function (a, b) { return String(a.due_date || '9999').localeCompare(String(b.due_date || '9999')); });
      var rows = some(todo, 4, function (h) {
        var due = esc(StudentViews.dueText(h)), late = h.due_date && daysUntil(h.due_date) < 0;
        return row(esc(h.title), esc(subjectName(h.subject)) + ' &middot; ' + (late ? '<span class="is-bad">' + due + '</span>' : due), 'Open', { tab: 'homework', hw: h.id });
      }, function (n) { return row(plural(n, 'more piece') + ' of homework', '', 'See all', { tab: 'homework' }); });
      var last = unreadIn(me.id) ? lastFrom(me.id) : null;
      if (last) rows.unshift(row('New message from ' + person(last.sender_id), snippet(last), 'Read', { tab: 'messages' }));
      // Marked in the last week
      var marked = D.submissions.filter(function (s) { return s.student_id === me.id && s.marked_at && homeworkById(s.homework_id) && daysUntil(localDay(new Date(s.marked_at))) >= -7; })
        .sort(function (a, b) { return a.marked_at < b.marked_at ? 1 : -1; }).slice(0, 3);
      return StudentViews.nextLesson() +
        section('To do', list(rows, 'Nothing to do. You\'re all caught up.')) +
        (marked.length ? section('Just marked', list(marked.map(function (s) {
          var got = totalMark(s.self_mark, s.mark) || s.mark;
          return row(esc(homeworkById(s.homework_id).title), (got ? '<span class="is-good">' + esc(got) + '</span> &middot; ' : '') + 'marked ' + esc(onDay(s.marked_at)), 'See feedback', { tab: 'homework', hw: s.homework_id });
        }))) : '') +
        (Papers.ready() ? section('Past papers', list([by(D.plans || [], 'student_id', me.id).length ? row(esc(Papers.sumText(me.id)), '', 'Open', { tab: 'papers' })
          : row('Choose your exam', 'Then tick off each past paper as you do it', 'Choose', { tab: 'papers' })])) : '');
    }

    document.addEventListener('click', function (e) {
      var b = e.target.closest('[data-do]');
      if (b && D) goTo(JSON.parse(b.dataset.do));
    });
    document.addEventListener('submit', function (e) {
      if (e.target.id !== 'job-add') return;
      e.preventDefault();
      var form = e.target, body = form.elements.body.value.trim();
      if (!body) return say(form, 'Type the job first.', 'error');
      busy(form, true); say(form, 'Adding…');
      client.from('ceo_jobs').insert({ body: body, due_on: form.elements.due.value || null }).select().single().then(check).then(function (job) {
        D.jobs.push(job);
        renderTab('today');
        $('job-add').elements.body.focus();
      }).catch(function (err) { busy(form, false); say(form, friendly(err), 'error'); });
    });
    document.addEventListener('change', function (e) {
      var id = e.target.dataset && e.target.dataset.job, job = id && by(D.jobs, 'id', id)[0], was = job && job.done_at;
      if (!job) return;
      var box = e.target, on = box.checked ? new Date().toISOString() : null;
      box.disabled = true;
      client.from('ceo_jobs').update({ done_at: on }).eq('id', id).then(check).then(function () {
        job = by(D.jobs, 'id', id)[0]; if (job) job.done_at = on;
        box.disabled = false; box.defaultChecked = box.checked;
        // Don't redraw over a job that's half typed
        box.closest('.job-row').classList.toggle('is-done', !!on);
        if ($('job-add') && !$('job-add').elements.body.value) { renderTab('today'); var again = document.querySelector('[data-job="' + id + '"]'); if (again) again.focus({ preventScroll: true }); }
      }).catch(function (err) { box.disabled = false; box.checked = !!was; say($('job-add'), friendly(err), 'error'); });
    });
    return { staff: staffHtml, student: studentHtml };
  })();

  // ---- Preview a student's area (tutors): their real screens, with only their data, nothing clickable ----
  var Preview = (function () {
    var sid = null, tab = 'today', box = null;
    function canSee(r, p) { return (r.subject === 'all' || (p.subjects || []).indexOf(r.subject) >= 0) && (!r.student_id || r.student_id === p.id); }
    function asStudent(id, fn) {
      var p = by(D.profiles, 'id', id)[0];
      if (!p) return;
      var keepMe = me, keepStaff = staff, keepD = D;
      var hw = (D.assigned || []).filter(function (a) { return a.student_id === id; }).map(function (a) { return a.homework_id; });
      var mine = function (x) { return x.student_id === id; };
      var view = Object.assign({}, D, {
        homework: D.homework.filter(function (h) { return hw.indexOf(h.id) >= 0; }),
        submissions: D.submissions.filter(mine),
        resources: D.resources.filter(function (r) { return canSee(r, p); }),
        lessons: (D.lessons || []).filter(mine),
        sessions: (D.sessions || []).filter(mine),
        billing: (D.billing || []).filter(mine),
        plans: D.plans && D.plans.filter(mine), papers: (D.papers || []).filter(mine),
        messages: [], notifications: [],
        staffNames: D.profiles.filter(function (x) { return x.role !== 'student'; }).map(function (x) { return { id: x.id, full_name: x.full_name }; }),
      });
      me = p; staff = false; D = view;
      try { fn(p); } finally { me = keepMe; staff = keepStaff; D = keepD; }
    }
    function draw() {
      var page = box.querySelector('.preview-page'), body = page.querySelector('.preview-body');
      box.querySelectorAll('[data-ptab]').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.ptab === tab)); });
      asStudent(sid, function (p) {
        page.querySelector('h1').textContent = tab === 'today' ? 'Hi, ' + firstName(p.full_name) : box.querySelector('[data-ptab="' + tab + '"]').textContent;
        if (tab === 'today') StudentViews.today(body);
        else if (tab === 'homework') { StudentViews.homework(body); body.querySelectorAll('details.hw-card').forEach(function (d) { d.open = true; }); }
        else if (tab === 'papers') body.innerHTML = Papers.box(p.id);
        else if (tab === 'payments') body.innerHTML = Pay.studentHtml();
        else Library.render(body, false);
      });
    }
    function open(id) {
      sid = id; tab = 'today';
      var p = by(D.profiles, 'id', id)[0];
      close();
      document.body.insertAdjacentHTML('beforeend', '<div class="preview-overlay" role="dialog" aria-modal="true" aria-label="Preview of ' + esc(firstName(p.full_name)) + '\'s student area">' +
        '<div class="preview-box"><div class="preview-top"><div><p class="preview-title">What ' + esc(firstName(p.full_name)) + ' sees</p>' +
        '<p class="portal-muted portal-small">A preview of their student area. Nothing in it can be clicked or changed.</p></div>' +
        '<div class="seg" role="tablist" aria-label="Page">' + [['today', 'Today'], ['homework', 'Homework']].concat(Papers.ready() ? [['papers', 'Past papers']] : [], [['payments', 'Payments'], ['resources', 'Resources']]).map(function (t) {
          return '<button type="button" role="tab" data-ptab="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
        '<button type="button" class="btn btn-small btn-ghost btn-cant" data-preview-close>Close</button></div>' +
        '<div class="preview-page" inert><div class="portal-head"><h1></h1></div>' +
        '<div class="preview-body"></div></div></div></div>');
      box = document.body.lastElementChild;
      document.documentElement.classList.add('has-preview');
      draw();
      box.querySelector('[data-preview-close]').focus();
    }
    function close() {
      if (box) box.remove();
      box = null;
      document.documentElement.classList.remove('has-preview');
    }
    document.addEventListener('click', function (e) {
      if (!box) return;
      var t = e.target.closest('[data-ptab]');
      if (t) { tab = t.dataset.ptab; draw(); return; }
      if (e.target.closest('[data-preview-close]') || e.target === box) close();
    });
    document.addEventListener('keydown', function (e) { if (box && e.key === 'Escape') close(); });
    return { open: open };
  })();

  var Intros = (function () {
    var TZ = 'Europe/London';
    var WEEKDAYS = [[1, 'Monday'], [2, 'Tuesday'], [3, 'Wednesday'], [4, 'Thursday'], [5, 'Friday'], [6, 'Saturday'], [0, 'Sunday']];
    var FIRST = 7 * 60, LAST = 22 * 60;  // the grid shows 7am to 10pm
    var week = 0, day = null, root = null, saving = false;

    function ukParts(d) {
      var o = {};
      new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        .formatToParts(d).forEach(function (p) { o[p.type] = p.value; });
      return { key: o.year + '-' + o.month + '-' + o.day, mins: (+o.hour) * 60 + (+o.minute) };
    }
    // The moment that is `mins` past midnight on a UK date
    function ukInstant(key, mins) {
      var a = key.split('-');
      var guess = Date.UTC(+a[0], a[1] - 1, +a[2], Math.floor(mins / 60), mins % 60);
      for (var i = 0; i < 2; i++) {
        var p = ukParts(new Date(guess)), b = p.key.split('-');
        var seen = Date.UTC(+b[0], b[1] - 1, +b[2], Math.floor(p.mins / 60), p.mins % 60);
        guess += Date.UTC(+a[0], a[1] - 1, +a[2], Math.floor(mins / 60), mins % 60) - seen;
      }
      return new Date(guess);
    }
    function keyDate(key) { var a = key.split('-'); return new Date(Date.UTC(+a[0], a[1] - 1, +a[2], 12)); }
    function addDays(key, n) { var d = keyDate(key); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
    function dow(key) { return keyDate(key).getUTCDay(); }
    function dayLabel(key, long) {
      return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: long ? 'long' : 'short', day: 'numeric', month: long ? 'long' : 'short' }).format(keyDate(key));
    }
    function clock(mins) {
      var h = Math.floor(mins / 60), m = mins % 60;
      return (h % 12 || 12) + ':' + String(m).padStart(2, '0') + (h < 12 || h === 24 ? 'am' : 'pm');
    }
    function toMins(t) { var a = String(t).split(':'); return (+a[0]) * 60 + (+a[1]); }
    function iso(d) { return new Date(d).toISOString(); }
    function whenText(at) { var p = ukParts(new Date(at)); return dayLabel(p.key, true) + ', ' + clock(p.mins); }

    function upcoming() {
      if (!D || !D.intros) return [];
      var now = Date.now();
      return D.intros.filter(function (b) { return b.status === 'booked' && new Date(b.ends_at).getTime() > now; });
    }

    // State of one of my 30 minute slots
    function slotState(at) {
      var t = iso(at);
      var booked = (D.intros || []).filter(function (b) { return b.tutor_id === me.id && b.status === 'booked' && iso(b.starts_at) === t; })[0];
      if (booked) return { kind: 'booked', booking: booked };
      var p = ukParts(at);
      var inPattern = D.rules.some(function (r) {
        return r.weekday === dow(p.key) && toMins(r.start_time) <= p.mins && p.mins + 30 <= toMins(r.end_time);
      });
      var change = D.changes.filter(function (c) { return iso(c.starts_at) === t; })[0];
      var open = change ? change.open : inPattern;
      return { kind: open ? 'open' : 'closed', inPattern: inPattern, change: change };
    }

    // --- WhatsApp reminders --------------------------------------------------------------------------
    // Each upcoming call has buttons that open WhatsApp with a message ready to send to the family's
    // phone. Nothing is sent automatically: the tutor checks it and presses send.
    function waNumber(phone) {
      var raw = String(phone || '').trim(), d = raw.replace(/\D/g, '');
      if (!d) return '';
      if (/^\+/.test(raw)) { if (/^440\d{10}$/.test(d)) d = '44' + d.slice(3); }   // +44 (0)7...
      else if (d.indexOf('00') === 0) d = d.slice(2);
      else if (d.indexOf('0') === 0) d = '44' + d.slice(1);                         // UK 07...
      return d.length >= 10 && d.length <= 15 ? d : '';
    }
    function dayWord(at) {
      var k = ukParts(new Date(at)).key, today = ukParts(new Date()).key;
      if (k === today) return 'today';
      if (k === addDays(today, 1)) return 'tomorrow';
      return 'on ' + dayLabel(k, true);
    }
    function waText(kind, b) {
      var p = ukParts(new Date(b.starts_at));
      var child = firstName(b.student_name) === 'there' ? 'your child' : firstName(b.student_name);
      var hi = 'Hi ' + firstName(b.parent_name);
      var meName = firstName(me.full_name) === 'there' ? 'your tutor' : firstName(me.full_name);
      var withWho = b.tutor_id === me.id ? 'with me' : 'with ' + firstName(nameOf(b.tutor_id));
      var link = b.meet_link ? '\n\nGoogle Meet link: ' + b.meet_link : '';
      if (kind === 'confirm') {
        return hi + ', it\'s ' + meName + ' from ' + brandOf(b.subject) + '. Thanks for booking ' + child + '\'s free intro call ' + withWho +
          ' on ' + dayLabel(p.key, true) + ' at ' + clock(p.mins) + ' (UK time).\n\n' +
          'It\'s 20 to 30 minutes on Google Meet, ideally on a laptop or tablet with a pen and paper ready.' + link +
          '\n\nYou\'ll also have a Google Calendar invitation by email. If you can\'t see it, please check your junk folder and mark it as not junk, so our emails reach you.' +
          '\n\nCould you reply YES to confirm? If the time doesn\'t work any more, just let me know and we\'ll find another.';
      }
      if (kind === 'reminder') {
        return hi + ', just a reminder that ' + child + '\'s free intro call ' + withWho + ' is ' + dayWord(b.starts_at) + ' at ' + clock(p.mins) + '.' + link +
          '\n\nSee you then!\n' + meName + ', ' + brandOf(b.subject);
      }
      return hi + ', I\'m on the Google Meet now for ' + child + '\'s intro call.' + (b.meet_link ? ' Here\'s the link: ' + b.meet_link : '') +
        '\n\nAre you still able to join? Happy to wait a few minutes, or we can find another time.';
    }
    function sentText(at) {
      if (!at) return '';
      var q = ukParts(new Date(at));
      return 'Opened ' + dayLabel(q.key) + ', ' + clock(q.mins);
    }
    function waHtml(b) {
      var num = waNumber(b.phone);
      if (!num) return '<div class="intro-wa"><p class="intro-wa-title">WhatsApp the family</p><p class="portal-muted portal-small">There\'s no phone number we can WhatsApp. Email them instead.</p></div>';
      function btn(kind, label, hint, done) {
        return '<div class="wa-row"><a class="btn btn-small btn-wa' + (done ? ' is-done' : '') + '" target="_blank" rel="noopener" data-wa="' + kind + '" data-id="' + esc(b.id) + '" href="https://wa.me/' + num + '?text=' + encodeURIComponent(waText(kind, b)) + '">' + label + '</a>' +
          '<span class="portal-muted portal-small">' + esc(done ? sentText(done) : hint) + '</span></div>';
      }
      var sent = [b.wa_confirm_at && 'confirmation', b.wa_reminder_at && 'reminder'].filter(Boolean);
      return fold('iw-' + b.id, 'WhatsApp the family', sent.length ? 'Done: ' + sent.join(' and ') : 'Confirm the booking, or send a reminder', '<div class="intro-wa">' +
        btn('confirm', '1. Confirm the booking', 'Send now. Asks them to reply YES.', b.wa_confirm_at) +
        btn('reminder', '2. Reminder', 'Send the day before, or that morning.', b.wa_reminder_at) +
        btn('waiting', 'They haven\'t joined', 'Send at the start time if nobody is there.', null) +
        '<p class="portal-muted portal-small">Each button opens WhatsApp with the message written for you. Check it, then press send.</p></div>');
    }

    // --- Who's taking each call -------------------------------------------------------------------------
    // Every booking goes to a free tutor automatically. Any tutor can then take a call, and the tutor
    // it's with can ask the others to cover it. Google moves the invitation to whoever takes it.
    function ownerHtml(b) {
      var mine = b.tutor_id === me.id, who = firstName(nameOf(b.tutor_id));
      if (b.needs_cover) {
        return '<div class="intro-owner is-cover"><p><strong>' + (mine ? 'You\'ve asked the others to take this one.' : esc(who) + ' can\'t make this one. Can you take it?') + '</strong></p>' +
          '<div class="intro-actions">' + (mine
            ? '<button type="button" class="text-button" data-cover="off" data-id="' + esc(b.id) + '">Never mind, I\'ll do it</button>'
            : '<button type="button" class="btn btn-small" data-take data-id="' + esc(b.id) + '">I\'ll take this one</button>') + '</div></div>';
      }
      return mine
        ? '<button type="button" class="text-button" data-cover="on" data-id="' + esc(b.id) + '">Can\'t make it? Ask the others</button>'
        : '<button type="button" class="btn btn-small btn-ghost btn-cant" data-take data-id="' + esc(b.id) + '">I\'ll take this one</button>';
    }

    // --- Their account, made from the booking ----------------------------------------------------------
    var shown = {};   // passwords just made, by student id: shown until the page is reloaded
    function accountHtml(b) {
      if (b.status === 'cancelled') return '';
      var p = b.student_id && by(D.profiles, 'id', b.student_id)[0];
      if (p) {
        var pw = shown[p.id];
        return '<div class="intro-account is-made"><p class="portal-small"><strong>Account set up.</strong> Login: ' + esc(p.email) + '</p>' +
          (pw ? passwordHtml(pw) : '') +
          '<div class="intro-actions"><button type="button" class="btn btn-small" data-acct-preview="' + esc(p.id) + '">Preview their student area</button>' +
          '<button type="button" class="text-button" data-acct-password="' + esc(p.id) + '">New password</button>' +
          '<button type="button" class="text-button res-delete" data-acct-remove="' + esc(b.id) + '">Delete account</button></div>' +
          '<p class="form-status" role="status" aria-live="polite"></p></div>';
      }
      return '<div class="intro-account"><div class="intro-actions"><button type="button" class="btn btn-small btn-ghost btn-cant" data-acct-open="' + esc(b.id) + '">Set up their account</button>' +
        '<span class="portal-muted portal-small">So you can show them their student area on the call.</span></div></div>';
    }
    function passwordHtml(pw) {
      return '<div class="acct-password"><p><span class="portal-muted portal-small">Login</span> <strong>' + esc(pw.email) + '</strong></p>' +
        '<p><span class="portal-muted portal-small">Password</span> <strong class="acct-pw">' + esc(pw.password) + '</strong></p>' +
        '<button type="button" class="btn btn-small" data-acct-copy="' + esc(pw.email + '|' + pw.password) + '">Copy both</button>' +
        '<p class="portal-muted portal-small">Nothing has been emailed. Send these with your welcome message. They can change the password in Settings.</p></div>';
    }
    function acctFormHtml(b) {
      var u = 'af-' + b.id.slice(0, 8);
      return '<form class="acct-form" data-id="' + esc(b.id) + '"><div class="field-row">' +
        '<div class="field"><label for="' + u + '-e">Login email</label><input id="' + u + '-e" name="login" type="email" required value="' + esc(b.email || '') + '" autocomplete="off"></div>' +
        '<div class="field"><label for="' + u + '-pn">Parent\'s name <span class="optional">Optional</span></label><input id="' + u + '-pn" name="pname" value="' + esc(b.parent_name || '') + '" autocomplete="off"></div></div>' +
        '<div class="field"><label for="' + u + '-pe">Parent\'s email for updates <span class="optional">Optional</span></label><input id="' + u + '-pe" name="pemail" type="email" value="' + esc(b.parent_name ? (b.email || '') : '') + '" autocomplete="off"></div>' +
        '<p class="portal-muted portal-small">The login email can be the student\'s or the parent\'s. Their card is filled in from the booking (name, subject, tutor, price, and a note with their year, exam board and grades). Nothing is emailed.</p>' +
        '<div class="intro-actions"><button class="btn btn-small" type="submit">Create account</button><button type="button" class="text-button" data-acct-close>Not now</button></div>' +
        '<p class="form-status" role="status" aria-live="polite"></p></form>';
    }
    function acctCall(body) {
      return client.functions.invoke('student-account', { body: body }).then(function (res) {
        if (res.error) {
          return (res.error.context && res.error.context.json ? res.error.context.json() : Promise.resolve({})).catch(function () { return {}; })
            .then(function (j) { throw new Error(j.error || 'Something went wrong. Please try again.'); });
        }
        if (res.data && res.data.error) throw new Error(res.data.error);
        return res.data;
      });
    }
    document.addEventListener('click', function (e) {
      var card = e.target.closest('.intro-card');
      if (!card) return;
      var b = by(D.intros || [], 'id', card.dataset.id)[0];
      var opener = e.target.closest('[data-acct-open]');
      if (opener && b) {
        var wrap = opener.closest('.intro-account');
        wrap.innerHTML = acctFormHtml(b);
        wrap.querySelector('input').focus();
        return;
      }
      if (e.target.closest('[data-acct-close]')) { refresh(); return; }
      var pv = e.target.closest('[data-acct-preview]');
      if (pv) { Preview.open(pv.dataset.acctPreview); return; }
      var cp = e.target.closest('[data-acct-copy]');
      if (cp) {
        var parts = cp.dataset.acctCopy.split('|');
        var text = 'www.primemathstutoring.co.uk/portal\nEmail: ' + parts[0] + '\nPassword: ' + parts[1];
        (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(function () { cp.textContent = 'Copied'; }, function () { cp.textContent = 'Select and copy them above'; });
        return;
      }
      var np = e.target.closest('[data-acct-password]');
      if (np) {
        if (!confirm('Make a new password? The old one stops working straight away.')) return;
        np.disabled = true;
        acctCall({ action: 'password', student_id: np.dataset.acctPassword }).then(function (r) { shown[r.student_id] = r; return refresh(); })
          .catch(function (err) { np.disabled = false; alert(err.message); });
        return;
      }
      var rm = e.target.closest('[data-acct-remove]');
      if (rm) {
        if (!confirm('Delete this account? Only do this if they aren\'t going ahead. It can\'t be undone.')) return;
        rm.disabled = true;
        acctCall({ action: 'remove', booking_id: rm.dataset.acctRemove }).then(refresh).catch(function (err) { rm.disabled = false; alert(err.message); });
      }
    });
    document.addEventListener('submit', function (e) {
      var f = e.target;
      if (!f.classList.contains('acct-form')) return;
      e.preventDefault();
      if (!f.login.value.trim()) return say(f, 'Add a login email.', 'error');
      busy(f, true); say(f, 'Setting it up…');
      acctCall({ action: 'create', booking_id: f.dataset.id, login_email: f.login.value.trim(), parent_name: f.pname.value.trim(), parent_email: f.pemail.value.trim() })
        .then(function (r) { shown[r.student_id] = r; return refresh(); })
        .catch(function (err) { busy(f, false); say(f, err.message, 'error'); });
    });

    // --- Bookings -------------------------------------------------------------------------------------
    // One line each until opened: who, when, which tutor and what it's for
    function bookingCard(b, open) {
      var past = new Date(b.ends_at).getTime() < Date.now();
      var mine = b.tutor_id === me.id;
      var facts = [
        ['Year', b.year_group], ['Subject', b.subject], ['Exam board', b.exam_board], ['Grades', b.grades],
        ['Parent', b.parent_name], ['Email', b.email], ['Phone', b.phone],
      ].filter(function (f) { return f[1]; });
      var statusText = { booked: past ? 'Needs an update' : 'Booked', done: 'Done', cancelled: 'Cancelled', no_show: 'No show' }[b.status];
      var live = b.status === 'booked' && !past, cover = live && b.needs_cover;
      return '<details class="hw-card intro-card' + (b.status !== 'booked' ? ' is-closed' : '') + (cover ? ' is-cover' : '') + '" data-id="' + esc(b.id) + '" data-keep="ic-' + esc(b.id) + '"' + (open === true ? ' open' : '') + '>' +
        sum(esc(b.student_name) + ' <span class="intro-when">' + esc(whenText(b.starts_at)) + '</span>',
          (mine ? 'With you' : 'With ' + esc(nameOf(b.tutor_id))) + (b.subject ? ' &middot; ' + esc(b.subject) : '') + (b.year_group ? ' &middot; ' + esc(b.year_group) : ''),
          '<span class="chip-status' + (b.status === 'done' ? ' is-marked' : live || b.status === 'booked' ? ' is-handed-in' : '') + '">' + esc(cover ? 'Needs cover' : statusText) + '</span>') +
        '<dl class="intro-facts">' + facts.map(function (f) {
          var v = f[0] === 'Email' ? '<a href="mailto:' + esc(f[1]) + '">' + esc(f[1]) + '</a>' : f[0] === 'Phone' ? '<a href="tel:' + esc(f[1].replace(/[^\d+]/g, '')) + '">' + esc(f[1]) + '</a>' : esc(f[1]);
          return '<div><dt>' + f[0] + '</dt><dd>' + v + '</dd></div>';
        }).join('') + '</dl>' +
        (b.notes ? '<p class="intro-notes"><strong>From the family:</strong> ' + multiline(b.notes) + '</p>' : '') +
        (cover && profileOf(b.tutor_id) ? ownerHtml(b) : '') +
        (live ? '<div class="intro-actions">' + (b.meet_link ? '<a class="btn btn-small" href="' + esc(Lessons.hostLink(b)) + '" target="_blank" rel="noopener">Open Google Meet</a>' : '') +
          (!cover && profileOf(b.tutor_id) ? ownerHtml(b) : '') + '</div>' +
          (b.meet_link ? '' : '<p class="portal-muted portal-small">No Google Meet link yet. Add your own link under "My intro settings" below, or email one to the family.</p>') : '') +
        accountHtml(b) + (live ? waHtml(b) : '') +
        '<form class="intro-notes-form" data-id="' + esc(b.id) + '"><label class="portal-small portal-muted" for="in-' + esc(b.id) + '">Your notes from the call (only tutors see these)</label>' +
        '<textarea id="in-' + esc(b.id) + '" rows="2" data-keep="in-' + esc(b.id) + '">' + esc(b.tutor_notes || '') + '</textarea>' +
        '<div class="intro-actions"><button class="btn btn-small btn-ghost" type="submit">Save notes</button>' +
        (b.status === 'booked'
          ? '<button type="button" class="btn btn-small" data-status="done">Mark as done</button>' +
            '<button type="button" class="text-button" data-status="no_show">No show</button>' +
            (!past ? '<button type="button" class="text-button res-delete" data-status="cancelled">Cancel call</button>' : '')
          : '<button type="button" class="text-button" data-status="booked">Undo</button>') +
        '</div><p class="form-status" role="status" aria-live="polite"></p></form></details>';
    }

    var whose = 'all';
    function bookingsHtml() {
      var list = upcoming().filter(function (b) { return whose === 'all' || b.tutor_id === me.id || b.needs_cover; });
      // Calls someone else needs covering come first.
      var ask = function (b) { return b.needs_cover && b.tutor_id !== me.id ? 1 : 0; };
      list.sort(function (a, b) { return ask(b) - ask(a) || new Date(a.starts_at) - new Date(b.starts_at); });
      var tutors = (D.profiles || []).filter(function (p) { return p.role === 'tutor' || p.role === 'admin'; }).length;
      var needs = (D.intros || []).filter(function (b) { return b.status === 'booked' && new Date(b.ends_at).getTime() <= Date.now(); });
      var older = (D.intros || []).filter(function (b) { return b.status !== 'booked'; }).reverse().slice(0, 20);
      var show = function (b) { return bookingCard(b, needs.length + list.length === 1 || ask(b) === 1); };
      return '<div class="lessons-head"><h2 class="portal-section-title">Upcoming intro calls</h2>' +
        (tutors > 1 ? '<div class="seg" role="tablist" aria-label="Whose calls">' + [['all', 'Everyone\'s'], ['mine', 'Mine']].map(function (t) {
          return '<button type="button" role="tab" data-whose="' + t[0] + '" aria-selected="' + (whose === t[0]) + '">' + t[1] + '</button>'; }).join('') + '</div>' : '') +
        '</div><div class="stack">' +
        needs.map(show).join('') +
        (list.length ? list.map(show).join('') : '<p class="empty">No intro calls booked yet. When a family books on the website, it shows here and you get a notification.</p>') +
        '</div>' +
        (older.length ? '<div class="folds">' + fold('intros-older', 'Past calls', plural(older.length, 'call'), '<div class="stack">' + older.map(function (b) { return bookingCard(b); }).join('') + '</div>') + '</div>' : '');
    }

    // --- My week grid ---------------------------------------------------------------------------------
    function gridHtml() {
      var today = ukParts(new Date()).key;
      var start = addDays(today, week * 7);
      var keys = [0, 1, 2, 3, 4, 5, 6].map(function (i) { return addDays(start, i); });
      if (!day || keys.indexOf(day) < 0) day = keys[0];
      var soon = Date.now() + 24 * 3600000;
      var rows = [];
      for (var m = FIRST; m < LAST; m += 30) rows.push(m);
      var cell = function (key, mins) {
        var at = ukInstant(key, mins), s = slotState(at);
        var past = at.getTime() < Date.now();
        var label = dayLabel(key, true) + ' ' + clock(mins) + ': ' + (s.kind === 'booked' ? 'booked by ' + s.booking.student_name : s.kind === 'open' ? 'open' : 'closed');
        return '<button type="button" class="avail-cell is-' + s.kind + (past ? ' is-past' : '') + (s.kind === 'open' && at.getTime() < soon ? ' is-soon' : '') +
          '" data-at="' + iso(at) + '"' + (past || s.kind === 'booked' ? ' disabled' : '') + ' aria-pressed="' + (s.kind === 'open') + '" aria-label="' + esc(label) + '" title="' + esc(label) + '">' +
          '<span>' + (s.kind === 'booked' ? esc(firstName(s.booking.student_name)) : clock(mins)) + '</span></button>';
      };
      var head = '<div class="avail-corner"></div>' + keys.map(function (k) {
        return '<div class="avail-head' + (k === day ? ' is-selected' : '') + '"><span>' + esc(dayLabel(k).split(' ')[0]) + '</span> ' + esc(dayLabel(k).split(' ').slice(1).join(' ')) + '</div>';
      }).join('');
      var body = rows.map(function (mins) {
        return '<div class="avail-time">' + (mins % 60 === 0 ? clock(mins) : '') + '</div>' + keys.map(function (k) {
          return '<div class="avail-slot' + (k === day ? ' is-selected' : '') + '">' + cell(k, mins) + '</div>';
        }).join('');
      }).join('');
      var chips = keys.map(function (k) {
        return '<button type="button" class="slot-day avail-day' + (k === day ? ' is-selected' : '') + '" data-day="' + k + '" aria-pressed="' + (k === day) + '">' +
          '<span class="slot-dow">' + esc(dayLabel(k).split(' ')[0]) + '</span><span class="slot-num">' + esc(String(+k.slice(8))) + '</span></button>';
      }).join('');
      return '<div class="avail-nav"><button type="button" class="slot-arrow" data-week="-1"' + (week === 0 ? ' disabled' : '') + ' aria-label="Earlier week">&#8249;</button>' +
        '<p class="slot-range">' + esc(dayLabel(keys[0])) + ' to ' + esc(dayLabel(keys[6])) + '</p>' +
        '<button type="button" class="slot-arrow" data-week="1"' + (week >= 5 ? ' disabled' : '') + ' aria-label="Later week">&#8250;</button></div>' +
        '<div class="avail-days">' + chips + '</div>' +
        '<div class="avail-grid" role="grid" aria-label="My intro call times">' + head + body + '</div>' +
        '<p class="avail-key portal-small"><span class="key is-open"></span> Open for intros <span class="key is-closed"></span> Closed <span class="key is-booked"></span> Booked</p>';
    }

    // --- Weekly pattern and settings ------------------------------------------------------------------
    function timeOptions(selected, from, to) {
      var out = '';
      for (var m = from; m <= to; m += 30) out += '<option value="' + String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0') + '"' + (m === selected ? ' selected' : '') + '>' + clock(m) + '</option>';
      return out;
    }
    function patternHtml() {
      return '<div class="pattern">' + WEEKDAYS.map(function (w) {
        var ranges = D.rules.filter(function (r) { return r.weekday === w[0]; });
        return '<div class="pattern-row"><p class="pattern-day">' + w[1] + '</p><div class="pattern-ranges">' +
          (ranges.length ? ranges.map(function (r) {
            return '<span class="pattern-range">' + clock(toMins(r.start_time)) + ' to ' + clock(toMins(r.end_time)) +
              ' <button type="button" class="pattern-remove" data-rule="' + esc(r.id) + '" aria-label="Remove ' + w[1] + ' ' + clock(toMins(r.start_time)) + ' to ' + clock(toMins(r.end_time)) + '">&times;</button></span>';
          }).join('') : '<span class="portal-muted portal-small">Not taking intros</span>') + '</div></div>';
      }).join('') + '</div>' +
        '<form class="pattern-add"><label class="portal-small portal-muted" for="pa-day">Add hours</label><div class="pattern-add-row">' +
        '<select id="pa-day" aria-label="Day">' + WEEKDAYS.map(function (w) { return '<option value="' + w[0] + '">' + w[1] + '</option>'; }).join('') +
        '<option value="weekdays">Every weekday</option><option value="weekend">Saturday and Sunday</option></select>' +
        '<select id="pa-from" aria-label="From">' + timeOptions(17 * 60, 6 * 60, 23 * 60) + '</select><span class="portal-muted">to</span>' +
        '<select id="pa-to" aria-label="To">' + timeOptions(21 * 60, 6 * 60 + 30, 23 * 60 + 30) + '</select>' +
        '<button class="btn btn-small" type="submit">Add</button></div><p class="form-status" role="status" aria-live="polite"></p></form>';
    }
    function settingsFormHtml() {
      var s = D.tutorSettings;
      return '<form class="intro-settings settings-form"><label class="intro-toggle"><input type="checkbox" id="is-takes"' + (s.takes_intros ? ' checked' : '') + '> ' +
        '<span><strong>Take intro calls</strong><span class="portal-muted portal-small">Untick to stop new bookings coming to you, for example on holiday.</span></span></label>' +
        '<fieldset class="intro-areas"><legend>Which intro calls do you take?</legend>' + Object.keys(AREAS).map(function (a) {
          return '<label class="tick"><input type="checkbox" name="intro-area" value="' + a + '"' + ((s.intro_areas || ['maths']).indexOf(a) >= 0 ? ' checked' : '') + '> <span>' + AREAS[a].name + '</span></label>';
        }).join('') + '</fieldset>' +
        '<div class="field"><label for="is-link">Your Google Meet link for intro calls <span class="optional">Optional</span></label>' +
        '<input id="is-link" type="url" placeholder="https://meet.google.com/abc-defg-hij" value="' + esc(s.intro_meet_link || '') + '" data-keep="is-link">' +
        '<p class="portal-muted portal-small">' + (D.meet && D.meet.connected ? 'Google Meet is connected, so every call gets its own link automatically. This one is only a backup.' : 'Families see this straight after booking. Make one in Google Meet ("Create a meeting for later") and reuse it. Once Google is connected (Lessons tab), every call gets its own link automatically.') + '</p></div>' +
        '<button class="btn btn-small" type="submit">Save</button><p class="form-status" role="status" aria-live="polite"></p></form>';
    }

    function render(r) {
      root = r;
      var days = [1, 2, 3, 4, 5, 6, 0].filter(function (d) { return D.rules.some(function (x) { return x.weekday === d; }); }).length;
      var s = D.tutorSettings, takes = Object.keys(AREAS).filter(function (a) { return (s.intro_areas || ['maths']).indexOf(a) >= 0; }).map(function (a) { return AREAS[a].name.toLowerCase(); });
      root.innerHTML = '<section class="intros-bookings" data-bookings>' + bookingsHtml() + '</section>' +
        '<div class="folds intros-hours">' + fold('intros-hours', 'My intro hours', days ? 'Open for bookings ' + (days === 7 ? 'every day' : plural(days, 'day') + ' a week') : 'No hours set yet, so families can\'t book with you',
          '<p class="portal-muted portal-small">Families can book any open slot from 24 hours ahead. Tap a slot to close it or open it just for that day.</p><div data-grid>' + gridHtml() + '</div>' +
          fold('intros-pattern', 'Usual weekly hours', 'The same every week, until you change them', patternHtml(), !days), !days) +
        fold('intros-settings', 'My intro settings', s.takes_intros ? 'Taking ' + esc(takes.join(' and ')) + ' intro calls' : 'Not taking intro calls at the moment', settingsFormHtml()) + '</div>';
    }
    function again() { keepState(root, function () { render(root); }, true); }
    function renderBookings() {
      var box = root && root.querySelector('[data-bookings]');
      if (box) keepState(box, function () { box.innerHTML = bookingsHtml(); });
      var grid = root && root.querySelector('[data-grid]');
      if (grid) grid.innerHTML = gridHtml();
    }
    function redrawGrid() { var g = root && root.querySelector('[data-grid]'); if (g) g.innerHTML = gridHtml(); }
    function reloadHours() {
      return Promise.all([
        client.from('availability_rules').select('*').eq('tutor_id', me.id).order('start_time', { ascending: true }),
        client.from('availability_changes').select('*').eq('tutor_id', me.id).gte('starts_at', new Date(Date.now() - 86400000).toISOString()),
      ]).then(function (r) { D.rules = check(r[0]); D.changes = check(r[1]); });
    }

    // --- Events ---------------------------------------------------------------------------------------
    document.addEventListener('click', function (e) {
      if (!root || !root.contains(e.target)) return;
      var wk = e.target.closest('[data-week]');
      if (wk && !wk.disabled) { week = Math.max(0, Math.min(5, week + (+wk.dataset.week))); day = null; redrawGrid(); return; }
      var dy = e.target.closest('[data-day]');
      if (dy) { day = dy.dataset.day; redrawGrid(); return; }

      var c = e.target.closest('.avail-cell');
      if (c && !c.disabled && !saving) {
        var at = new Date(c.dataset.at), s = slotState(at);
        // Back to the usual pattern if that gives the state we want, otherwise save a one-off change.
        var wantOpen = s.kind !== 'open';
        var job = s.change && wantOpen === s.inPattern
          ? client.from('availability_changes').delete().eq('tutor_id', me.id).eq('starts_at', at.toISOString())
          : client.from('availability_changes').upsert({ tutor_id: me.id, starts_at: at.toISOString(), open: wantOpen });
        saving = true;
        c.classList.add('is-saving');
        job.then(check).then(reloadHours).then(function () { saving = false; redrawGrid(); })
          .catch(function (err) { saving = false; c.classList.remove('is-saving'); alert(friendly(err)); });
        return;
      }

      var rm = e.target.closest('.pattern-remove');
      if (rm) {
        client.from('availability_rules').delete().eq('id', rm.dataset.rule).then(check).then(reloadHours)
          .then(function () { again(); }).catch(function (err) { alert(friendly(err)); });
        return;
      }

      var wh = e.target.closest('[data-whose]');
      if (wh) { whose = wh.dataset.whose; renderBookings(); return; }

      var tk = e.target.closest('.intro-card [data-take]');
      var cv = e.target.closest('.intro-card [data-cover]');
      if (tk || cv) {
        var el = tk || cv, bk = by(D.intros, 'id', el.dataset.id)[0];
        if (!bk) return;
        if (tk && !confirm('Take ' + firstName(bk.student_name) + '\'s intro call on ' + whenText(bk.starts_at) + '?\n\nIt moves to you, ' + firstName(nameOf(bk.tutor_id)) + ' is told, and Google sends the family an updated invitation with your name (same Meet link).')) return;
        if (cv && cv.dataset.cover === 'on' && !confirm('Ask the other tutors to take ' + firstName(bk.student_name) + '\'s call? They all get a notification. It stays with you until someone takes it.')) return;
        el.disabled = true;
        (tk ? client.rpc('take_intro', { p_id: bk.id }) : client.rpc('ask_cover_intro', { p_id: bk.id, p_on: cv.dataset.cover === 'on' }))
          .then(check).then(refresh).catch(function (err) { el.disabled = false; alert(friendly(err)); });
        return;
      }

      var wa = e.target.closest('.intro-card [data-wa]');
      if (wa) {
        // Let the link open WhatsApp, and note that this message has been done.
        var field = { confirm: 'wa_confirm_at', reminder: 'wa_reminder_at' }[wa.dataset.wa];
        if (!field) return;
        var patch = { updated_at: new Date().toISOString() };
        patch[field] = new Date().toISOString();
        client.from('intro_bookings').update(patch).eq('id', wa.dataset.id).select().single().then(check).then(function (row) {
          D.intros = D.intros.map(function (x) { return x.id === row.id ? row : x; });
          var hint = wa.parentNode.querySelector('span');
          wa.classList.add('is-done');
          if (hint) hint.textContent = sentText(row[field]);
        }).catch(function () { /* the message still opened; the tick just isn't saved */ });
        return;
      }

      var st = e.target.closest('.intro-card [data-status]');
      if (st) {
        var form = st.closest('form'), id = form.dataset.id, to = st.dataset.status;
        if (to === 'cancelled' && !confirm('Cancel this intro call? The time opens up again. Remember to let the family know.')) return;
        say(form, 'Saving…');
        client.from('intro_bookings').update({ status: to, updated_at: new Date().toISOString() }).eq('id', id).select().single()
          .then(check).then(refresh).catch(function (err) { say(form, friendly(err), 'error'); });
      }
    });

    document.addEventListener('submit', function (e) {
      var form = e.target;
      if (!root || !root.contains(form)) return;
      if (form.classList.contains('intro-notes-form')) {
        e.preventDefault();
        say(form, 'Saving…');
        client.from('intro_bookings').update({ tutor_notes: form.querySelector('textarea').value.trim(), updated_at: new Date().toISOString() })
          .eq('id', form.dataset.id).select().single().then(check).then(function (row) {
            D.intros = D.intros.map(function (b) { return b.id === row.id ? row : b; });
            say(form, 'Saved.', 'success');
          }).catch(function (err) { say(form, friendly(err), 'error'); });
      }
      if (form.classList.contains('pattern-add')) {
        e.preventDefault();
        var which = form.querySelector('#pa-day').value, from = form.querySelector('#pa-from').value, to = form.querySelector('#pa-to').value;
        if (toMins(to) <= toMins(from)) return say(form, 'The end time needs to be after the start time.', 'error');
        var days = which === 'weekdays' ? [1, 2, 3, 4, 5] : which === 'weekend' ? [6, 0] : [+which];
        // Overlapping hours would be counted twice, so stop them here.
        var clash = D.rules.some(function (r) {
          return days.indexOf(r.weekday) !== -1 && toMins(r.start_time) < toMins(to) && toMins(from) < toMins(r.end_time);
        });
        if (clash) return say(form, 'That overlaps hours you already have. Remove those first, or pick other times.', 'error');
        say(form, 'Saving…');
        client.from('availability_rules').insert(days.map(function (d) { return { tutor_id: me.id, weekday: d, start_time: from, end_time: to }; }))
          .then(check).then(reloadHours).then(function () { again(); }).catch(function (err) { say(form, friendly(err), 'error'); });
      }
      if (form.classList.contains('intro-settings')) {
        e.preventDefault();
        var link = form.querySelector('#is-link').value.trim();
        if (link && !/^https:\/\/meet\.google\.com\/[a-z0-9\-]+(\?\S*)?$/i.test(link)) return say(form, 'That doesn\'t look like a Google Meet link. It should start https://meet.google.com/', 'error');
        var takes = form.querySelector('#is-takes').checked;
        var areas = Array.from(form.querySelectorAll('[name="intro-area"]:checked')).map(function (i) { return i.value; });
        if (takes && !areas.length) return say(form, 'Tick maths, science or both.', 'error');
        say(form, 'Saving…');
        client.from('tutor_settings').upsert({ tutor_id: me.id, takes_intros: takes, intro_areas: areas, intro_meet_link: link, updated_at: new Date().toISOString() })
          .select().single().then(check).then(function (row) { D.tutorSettings = row; say(form, 'Saved.', 'success'); })
          .catch(function (err) { say(form, friendly(err), 'error'); });
      }
    });

    return { render: render, renderBookings: renderBookings, upcoming: upcoming, whenText: whenText, ukParts: ukParts, waNumber: waNumber, acctCall: acctCall };
  })();

  // --- Templates (tutors) ---------------------------------------------------------------------------
  // Ready-written messages. Pick a student and a month, and {{fields}} fill in from the student area;
  // [brackets] are left for the tutor. Nothing is sent from here: it opens WhatsApp or email to check and send.
  var Templates = (function () {
    var TZ = 'Europe/London', DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    var section = '', q = '', student = '', month = '', open = null, editing = null, drafts = {}, note = null;
    var root = null;
    // What each field shows if we don't know it yet
    var BLANK = { parent: 'parent\'s name', child: 'child\'s name', child_full: 'child\'s full name', tutor: 'tutor\'s name', me: 'your name',
      login: 'login email', price: 'price', day: 'day', time: 'time', next: 'day, date and time', when_line: 'When lessons are',
      month: 'month', today: 'today\'s date', site: 'website', lessons: 'List of lessons', total: 'total', count: 'number of lessons',
      my_lessons: 'List of your lessons', my_hours: 'total hours' };

    function rows() { return D.templates || []; }
    function sections() { return rows().map(function (t) { return t.section; }).filter(function (s, i, a) { return a.indexOf(s) === i; }); }
    function first(name) { return (name || '').trim().split(/\s+/)[0] || ''; }
    function plural(n, one) { return n + ' ' + one + (n === 1 ? '' : 's'); }
    function monthOf(d) { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(d)).slice(0, 7); }
    function monthName(k) { return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(k + '-15T12:00:00Z')); }
    // This month and the five before it, leaving out any the page hasn't got every lesson for
    function months() {
      var s = D.sessions || [], from = s.length >= 400 ? monthOf(s[s.length - 1].starts_at) : '', out = [], k = monthOf(Date.now());
      for (var i = 0; i < 6 && k > from; i++) { out.push(k); var y = +k.slice(0, 4), m = +k.slice(5) - 1; k = m ? y + '-' + String(m).padStart(2, '0') : (y - 1) + '-12'; }
      return out;
    }
    function inMonth(x) { return monthOf(x.starts_at) === month; }
    function oldestFirst(a, b) { return new Date(a.starts_at) - new Date(b.starts_at); }
    function booking() { return (D.intros || []).filter(function (b) { return student && b.student_id === student; })[0]; }
    function hoursText(mins) { return plural(Math.round(mins / 60 * 100) / 100, 'hour'); }

    function values() {
      var p = student ? profileOf(student) : null, b = booking(), v = { me: first(me.full_name), site: 'https://www.primemathstutoring.co.uk',
        month: monthName(month), today: new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' }).format(new Date()) };
      if (p) {
        v.parent = first(p.parent_name) || first(b && b.parent_name);
        v.child = first(p.full_name); v.child_full = p.full_name; v.login = p.email;
        v.tutor = teamOf(p).map(function (id) { return first((profileOf(id) || {}).full_name); }).join(' and ');
        v.price = p.hourly_rate_pence ? Pay.money(p.hourly_rate_pence) : '';
        var mine = (D.lessons || []).filter(function (l) { return l.student_id === p.id && l.status === 'active'; });
        if (mine.length) {
          v.day = DAYS[mine[0].weekday]; v.time = Lessons.clock(Lessons.toMins(mine[0].start_time));
          var next = Lessons.coming(mine, 60).filter(function (r) { return !r.cancel && !r.live; })[0];
          if (next) v.next = Lessons.dayLabel(next.key) + ' at ' + Lessons.clock(next.start);
          v.when_line = 'Lessons are on ' + mine.map(function (l) { return DAYS[l.weekday] + 's at ' + Lessons.clock(Lessons.toMins(l.start_time)); }).join(' and ') +
            (next ? '. The next one is ' + v.next : '') + '.';
        }
        // The month's lessons that cost something, or were free. Cancelled ones with no fee aren't listed.
        var list = (D.sessions || []).filter(function (x) { return x.student_id === p.id && inMonth(x) && (x.status === 'happened' || x.status === 'late_cancel'); }).sort(oldestFirst);
        var total = 0, n = 0;
        var lines = list.map(function (x) {
          var amt = Pay.amountOf(x), free = x.charge_status === 'free', back = x.charge_status === 'refunded';
          if (x.status === 'late_cancel' && !amt) return '';
          if (!free && !back) total += amt;
          n++;
          return '• ' + Pay.when(x.starts_at) + ', ' + (x.status === 'late_cancel' ? 'late cancellation' : Pay.lengthText(x.minutes)) + ': ' +
            (free ? 'free' : Pay.money(amt) + (back ? ' (refunded)' : ''));
        }).filter(Boolean);
        if (n) { v.lessons = lines.join('\n'); v.total = Pay.money(total); v.count = plural(n, 'lesson'); }
      }
      // My own hours: every lesson I taught that month and marked as happened
      var taught = {}, mins = 0;
      (D.sessions || []).filter(function (x) { return x.tutor_id === me.id && x.status === 'happened' && inMonth(x); }).forEach(function (x) {
        var t = taught[x.student_id] = taught[x.student_id] || { n: 0, mins: 0 }; t.n++; t.mins += x.minutes; mins += x.minutes;
      });
      var ids = Object.keys(taught);
      if (ids.length) {
        v.my_lessons = ids.map(function (id) { return '• ' + nameOf(id) + ': ' + plural(taught[id].n, 'lesson') + ', ' + hoursText(taught[id].mins); }).sort().join('\n');
        v.my_hours = hoursText(mins);
      }
      return v;
    }
    // The templates are written for maths. In Science they say science instead; read them through before sending.
    function fill(text, v) {
      if (area === 'science') text = text.replace(/Prime Maths/g, 'Prime Science').replace(/^.*Further Maths.*\n/gm, '').replace(/A level maths/gi, 'A level physics').replace(/\bmaths\b(?!tutoring)/g, 'science').replace(/\bMaths\b/g, 'Science');
      return text.replace(/\{\{(\w+)\}\}/g, function (all, k) { return v[k] || '[' + (BLANK[k] || k) + ']'; }); }
    function gaps(text) { return (text.match(/\[[^\]\n]+\]/g) || []).length; }
    function draftKey(t) { return [t.id, student, month].join('|'); }
    function textOf(t, v) { var d = drafts[draftKey(t)]; return d || { subject: fill(t.subject, v), body: fill(t.body, v) }; }

    // Things worth knowing before sending this one
    function warnings(t) {
      var out = [], uses = function (k) { return t.body.indexOf('{{' + k + '}}') !== -1; };
      if (area === 'science' && /trustpilot/i.test(t.body)) out.push('This link goes to Prime Maths Tutoring\'s reviews. Prime Science needs its own Trustpilot page first.');
      if (!t.ready) out.push('This one isn\'t ready to send yet. Only admins can see it.');
      if (uses('my_lessons') || uses('lessons')) {
        var left = (D.sessions || []).filter(function (x) { return x.status === 'to_check' && inMonth(x) && (uses('lessons') ? student && x.student_id === student : x.tutor_id === me.id); }).length;
        if (left) out.push(plural(left, 'lesson') + ' that month ' + (left === 1 ? 'isn\'t' : 'aren\'t') + ' marked in the Lessons tab yet, so ' + (left === 1 ? 'it isn\'t' : 'they aren\'t') + ' counted here.');
        if (uses('lessons') && student) {
          var failed = (D.sessions || []).filter(function (x) { return x.student_id === student && inMonth(x) && x.charge_status === 'failed'; }).length;
          if (failed) out.push(plural(failed, 'payment') + ' for that month didn\'t go through. Sort that out first.');
          if ((Pay.billingOf(student) || {}).status !== 'active') out.push('Automatic payments aren\'t set up for this student, so check what this says about paying.');
        }
        if (uses('lessons') && !student) out.push('Choose a student at the top to fill in their lessons.');
      }
      return out;
    }
    function gapText(n) { return n ? plural(n, 'thing') + ' in [brackets] still to fill in.' : 'Nothing left to fill in. Read it through, then send.'; }

    function panelHtml(t, v) {
      var x = textOf(t, v), id = esc(t.id), p = student && profileOf(student);
      return '<div class="bank-panel form">' +
        warnings(t).map(function (w) { return '<p class="tpl-warn portal-small">' + esc(w) + '</p>'; }).join('') +
        '<div class="field"><label for="tpl-body">Message</label><textarea id="tpl-body" class="tpl-body" data-tpl-text="body" rows="' +
          Math.min(24, x.body.split('\n').reduce(function (n, l) { return n + 1 + Math.floor(l.length / 85); }, 1)) + '">' + esc(x.body) + '</textarea></div>' +
        '<p class="portal-muted portal-small" data-tpl-gaps>' + gapText(gaps(x.body)) + '</p>' +
        '<div class="field"><label for="tpl-subject">Subject, if you email it</label><input id="tpl-subject" data-tpl-text="subject" value="' + esc(x.subject) + '"></div>' +
        '<div class="intro-actions"><button type="button" class="btn btn-small btn-wa" data-tpl-send="wa">Open in WhatsApp</button>' +
        '<button type="button" class="btn btn-small btn-ghost" data-tpl-send="copy">Copy</button>' +
        '<button type="button" class="btn btn-small btn-ghost" data-tpl-send="email">Email</button>' +
        (drafts[draftKey(t)] ? '<button type="button" class="text-button" data-tpl-reset>Start again</button>' : '') +
        (me.role === 'admin' ? '<button type="button" class="text-button" data-tpl-edit="' + id + '">Change this template</button>' : '') + '</div>' +
        '<p class="form-status" role="status" aria-live="polite"></p>' +
        (t.audience === 'parent' && p && !p.parent_name && !(booking() || {}).parent_name
          ? '<p class="portal-muted portal-small">Add the parent\'s name and email on ' + esc(first(p.full_name)) + '\'s card in Students, and they\'ll fill in here.</p>' : '') + '</div>';
    }
    function editHtml(t) {
      t = t || { id: '', section: section || sections()[0] || '', title: '', audience: 'parent', hint: '', subject: '', body: '', ready: true };
      return '<form class="bank-panel form" data-tpl-form="' + esc(t.id) + '" novalidate>' +
        '<div class="field-row"><div class="field"><label for="tf-title">Name</label><input id="tf-title" name="title" maxlength="120" value="' + esc(t.title) + '"></div>' +
        '<div class="field"><label for="tf-section">Section</label><input id="tf-section" name="section" maxlength="60" list="tf-sections" value="' + esc(t.section) + '">' +
        '<datalist id="tf-sections">' + sections().map(function (s) { return '<option value="' + esc(s) + '">'; }).join('') + '</datalist></div></div>' +
        '<div class="field"><label for="tf-audience">Who it\'s to</label><select id="tf-audience" name="audience">' + [['parent', 'A parent'], ['student', 'A student'], ['tutor', 'A tutor']].map(function (o) {
          return '<option value="' + o[0] + '"' + (t.audience === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="tf-hint">When to use it</label><input id="tf-hint" name="hint" maxlength="500" value="' + esc(t.hint) + '"></div>' +
        '<div class="field"><label for="tf-subject">Email subject</label><input id="tf-subject" name="subject" maxlength="200" value="' + esc(t.subject) + '"></div>' +
        '<div class="field"><label for="tf-body">Message</label><textarea id="tf-body" class="tpl-body" name="body" maxlength="5000" rows="14">' + esc(t.body) + '</textarea></div>' +
        '<details class="bank-others"><summary>Fields that fill themselves in</summary><p class="portal-muted portal-small">' +
          Object.keys(BLANK).map(function (k) { return '<code>{{' + k + '}}</code> ' + esc(BLANK[k].charAt(0).toLowerCase() + BLANK[k].slice(1)); }).join(', ') +
          '. Put anything the tutor should fill in by hand in [square brackets].</p></details>' +
        '<label class="tpl-check"><input type="checkbox" name="ready"' + (t.ready ? ' checked' : '') + '> Ready for tutors to use</label>' +
        '<div class="intro-actions"><button class="btn btn-small" type="submit">Save</button><button type="button" class="text-button" data-tpl-cancel>Cancel</button>' +
        (t.id ? '<button type="button" class="text-button res-delete" data-tpl-delete="' + esc(t.id) + '">Delete</button>' : '') + '</div>' +
        '<p class="form-status" role="status" aria-live="polite"></p></form>';
    }
    function rowHtml(t, v) {
      var on = open === t.id;
      return '<article class="bank-row' + (on ? ' is-open' : '') + '" data-tpl="' + esc(t.id) + '"><div class="bank-top"><div class="bank-name"><h3>' + esc(t.title) + '</h3>' +
        '<p class="portal-muted portal-small">' + esc(t.hint) + '</p></div><div class="bank-files">' + (t.ready ? '' : '<span class="chip-status">Not ready</span>') +
        '<button type="button" class="btn btn-small' + (on ? ' btn-ghost' : '') + '" data-tpl-open aria-expanded="' + on + '">' + (on ? 'Close' : 'Open') + '</button></div></div>' +
        (on ? (editing === t.id ? editHtml(t) : panelHtml(t, v)) : '') + '</article>';
    }
    function listHtml() {
      var words = q.toLowerCase().split(/\s+/).filter(Boolean), v = values();
      var list = rows().filter(function (t) {
        if (!words.length) return t.section === section;
        var hay = (t.title + ' ' + t.hint + ' ' + t.section + ' ' + t.body).toLowerCase();
        return words.every(function (w) { return hay.indexOf(w) !== -1; });
      });
      return list.map(function (t) { return rowHtml(t, v); }).join('') ||
        '<p class="empty">' + (words.length ? 'No templates match that.' : 'No templates yet.') + '</p>';
    }
    function chipsHtml() {
      return sections().map(function (s) { return '<button type="button" role="tab" data-tpl-section="' + esc(s) + '" aria-selected="' + (!q.trim() && s === section) + '">' + esc(s) + '</button>'; }).join('');
    }
    function drawList() { root.querySelector('[data-tpl-list]').innerHTML = listHtml(); root.querySelector('[data-tpl-chips]').innerHTML = chipsHtml(); }

    function render(el) {
      root = el;
      var ms = months();
      if (ms.indexOf(month) === -1) month = ms[0] || monthOf(Date.now());
      if (sections().indexOf(section) === -1) section = sections()[0] || '';
      if (student && !profileOf(student)) student = '';
      var opt = function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === student ? ' selected' : '') + '>' + esc(p.full_name || p.email) + '</option>'; };
      var mine = students().filter(isMine), rest = students().filter(function (p) { return !isMine(p); });
      el.innerHTML = '<div class="stack"><div><h2 class="portal-section-title">Templates</h2>' +
        '<p class="portal-muted">Choose the student, open a message, fill in anything in [brackets], and send it yourself from WhatsApp or email.</p></div>' +
        '<div class="form tpl-pick"><div class="field"><label for="tpl-student">Student</label><select id="tpl-student"><option value="">No one chosen</option>' +
          (mine.length ? '<optgroup label="My students">' + mine.map(opt).join('') + '</optgroup>' : '') +
          (rest.length ? '<optgroup label="Other students">' + rest.map(opt).join('') + '</optgroup>' : '') + '</select></div>' +
        '<div class="field"><label for="tpl-month">Month, for statements and hours</label><select id="tpl-month">' +
          ms.map(function (k) { return '<option value="' + k + '"' + (k === month ? ' selected' : '') + '>' + monthName(k) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="tpl-search">Search</label><input id="tpl-search" type="search" placeholder="e.g. late, refund, mocks" value="' + esc(q) + '"></div></div>' +
        '<div class="seg" role="tablist" aria-label="Sections" data-tpl-chips>' + chipsHtml() + '</div>' +
        '<div class="stack tpl-list" data-tpl-list>' + listHtml() + '</div>' +
        (me.role === 'admin' ? (editing === 'new' ? '<div class="bank-row is-open"><h3>New template</h3>' + editHtml(null) + '</div>'
          : '<div><button type="button" class="btn btn-small btn-ghost" data-tpl-new>Add a template</button></div>') : '') + '</div>';
      if (note) { var row = el.querySelector('[data-tpl="' + note.id + '"] .form-status'); if (row) { row.textContent = note.text; row.className = 'form-status is-success'; } note = null; }
    }

    function current() { return by(rows(), 'id', open)[0]; }
    document.addEventListener('input', function (e) {
      if (e.target.id === 'tpl-search') { q = e.target.value; open = editing = null; drawList(); return; }
      if (!e.target.dataset || !e.target.dataset.tplText || !current()) return;
      var panel = e.target.closest('.bank-panel');
      drafts[draftKey(current())] = { subject: panel.querySelector('[data-tpl-text=subject]').value, body: panel.querySelector('[data-tpl-text=body]').value };
      panel.querySelector('[data-tpl-gaps]').textContent = gapText(gaps(panel.querySelector('[data-tpl-text=body]').value));
    });
    document.addEventListener('change', function (e) {
      if (e.target.id === 'tpl-student') { student = e.target.value; drawList(); }
      if (e.target.id === 'tpl-month') { month = e.target.value; drawList(); }
    });
    document.addEventListener('submit', function (e) {
      var form = e.target;
      if (!form.dataset || form.dataset.tplForm === undefined) return;
      e.preventDefault();
      var id = form.dataset.tplForm, row = { updated_at: new Date().toISOString(), ready: form.elements.ready.checked, audience: form.elements.audience.value };
      ['title', 'section', 'hint', 'subject'].forEach(function (k) { row[k] = form.elements[k].value.trim(); });
      row.body = form.elements.body.value.trim();
      if (!row.title || !row.section || !row.body) return say(form, 'Add a name, a section and the message.', 'error');
      busy(form, true); say(form, 'Saving…');
      (id ? client.from('message_templates').update(row).eq('id', id).select().single()
        : client.from('message_templates').insert(row).select().single()).then(check).then(function (saved) {
        Object.keys(drafts).forEach(function (k) { if (k.indexOf(saved.id + '|') === 0) delete drafts[k]; });
        editing = null; open = saved.id; section = saved.section; q = ''; note = { id: saved.id, text: 'Saved.' };
        return load().then(function () { renderTab(tab); });
      }).catch(function (err) { busy(form, false); say(form, friendly(err), 'error'); });
    });
    document.addEventListener('click', function (e) {
      if (!root || !root.contains(e.target)) return;
      var hit = function (s) { return e.target.closest(s); }, b;
      if ((b = hit('[data-tpl-section]'))) { section = b.dataset.tplSection; q = ''; open = editing = null; render(root); return; }
      if (hit('[data-tpl-open]')) { var id = hit('[data-tpl]').dataset.tpl; open = open === id ? null : id; editing = null; render(root); return; }
      if ((b = hit('[data-tpl-edit]'))) { editing = b.dataset.tplEdit; render(root); return; }
      if (hit('[data-tpl-new]')) { editing = 'new'; open = null; render(root); $('tf-title').focus(); return; }
      if (hit('[data-tpl-cancel]')) { editing = null; render(root); return; }
      if (hit('[data-tpl-reset]')) { delete drafts[draftKey(current())]; render(root); return; }
      if ((b = hit('[data-tpl-delete]'))) {
        if (!confirm('Delete this template for everyone?')) return;
        client.from('message_templates').delete().eq('id', b.dataset.tplDelete).then(check).then(function () { open = editing = null; return load(); })
          .then(function () { renderTab(tab); }).catch(function (err) { alert(friendly(err)); });
        return;
      }
      if (!(b = hit('[data-tpl-send]'))) return;
      var how = b.dataset.tplSend, t = current(), x = textOf(t, values()), n = gaps(x.body), panel = b.closest('.bank-panel');
      if (how !== 'copy' && (n || !t.ready) && !confirm((t.ready ? '' : 'This template isn\'t ready to send yet. ') + (n ? 'There ' + (n === 1 ? 'is' : 'are') + ' still ' + plural(n, 'thing') + ' in [brackets] to fill in. ' : '') + 'Open it anyway?')) return;
      if (how === 'copy') {
        (navigator.clipboard ? navigator.clipboard.writeText(x.body) : Promise.reject()).then(function () { say(panel, 'Copied.', 'success'); },
          function () { panel.querySelector('textarea').select(); say(panel, 'Press Ctrl+C (or Cmd+C) to copy it.'); });
      } else if (how === 'wa') {
        var num = t.audience === 'parent' ? Intros.waNumber((booking() || {}).phone) : '';
        window.open('https://wa.me/' + num + '?text=' + encodeURIComponent(x.body), '_blank', 'noopener');
      } else {
        var p = student && profileOf(student), to = !p ? '' : t.audience === 'parent' ? p.parent_email || '' : t.audience === 'student' ? p.email : '';
        location.href = 'mailto:' + encodeURIComponent(to) + '?subject=' + encodeURIComponent(x.subject) + '&body=' + encodeURIComponent(x.body.replace(/\n/g, '\r\n'));
      }
    });
    return { render: render };
  })();

  // --- Choosing who homework is for: search and pick, so it still works with hundreds of students ------
  var HwPick = (function () {
    var picked = [];          // student ids, in the order they were added
    var active = -1;          // highlighted option, for the keyboard
    var shown = [];           // the options on screen
    function subject() { return $('hw-subject').value; }
    function takes(p) { return (p.subjects || []).indexOf(subject()) !== -1; }
    function pool() { return students().filter(takes); }
    function label(p) { return p.full_name || p.email; }
    function mine() { return pool().filter(isMine); }

    function render() {
      picked = picked.filter(function (id) { var p = profileOf(id); return p && takes(p); });
      $('hw-students').innerHTML = picked.map(function (id) {
        var p = profileOf(id);
        return '<span class="token"><input type="checkbox" value="' + esc(id) + '" checked hidden>' + esc(label(p)) +
          '<button type="button" data-unpick="' + esc(id) + '" aria-label="Remove ' + esc(label(p)) + '">&times;</button></span>';
      }).join('');
      var left = mine().filter(function (p) { return picked.indexOf(p.id) === -1; });
      var add = $('hw-add-mine');
      add.hidden = !left.length;
      add.textContent = picked.length || left.length < mine().length ? '+ Add the rest of my students (' + left.length + ')' : '+ Add all my students (' + left.length + ')';
      $('hw-students-empty').hidden = pool().length > 0;
      $('hw-search').disabled = !pool().length;
      if (!$('hw-options').hidden) list();
      if (HwFile) HwFile.draw();   // "Already shared with" follows who's picked
    }

    function list() {
      var q = $('hw-search').value.trim().toLowerCase();
      var words = q.split(/\s+/).filter(Boolean);
      shown = pool().filter(function (p) {
        var hay = (label(p) + ' ' + (p.email || '')).toLowerCase();
        return picked.indexOf(p.id) === -1 && words.every(function (w) { return hay.indexOf(w) !== -1; });
      }).sort(function (a, b) {
        var ra = isMine(a) ? 0 : 1, rb = isMine(b) ? 0 : 1;
        if (q) { ra = ra * 2 + (label(a).toLowerCase().indexOf(q) === 0 ? 0 : 1); rb = rb * 2 + (label(b).toLowerCase().indexOf(q) === 0 ? 0 : 1); }
        return ra - rb || label(a).localeCompare(label(b));
      });
      var more = shown.length - 8;
      shown = shown.slice(0, 8);
      if (active >= shown.length) active = shown.length - 1;
      var box = $('hw-options');
      box.innerHTML = shown.length ? shown.map(function (p, i) {
        var with_ = p.tutor_id && !isMine(p) ? 'With ' + teamNames(p) : !p.tutor_id ? 'No tutor yet' : '';
        return '<li role="option" id="hw-opt-' + i + '" data-pick="' + esc(p.id) + '" aria-selected="' + (i === active) + '"' + (i === active ? ' class="is-active"' : '') + '>' +
          '<span>' + esc(label(p)) + '</span>' + (with_ ? '<span class="portal-muted">' + esc(with_) + '</span>' : '') + '</li>';
      }).join('') + (more > 0 ? '<li class="picker-more" role="presentation">' + plural(more, 'more student') + ': keep typing to narrow it down</li>' : '')
        : '<li class="picker-more" role="presentation">' + (q ? 'No student called that takes this subject.' : 'Everyone who takes this subject is already added.') + '</li>';
      box.hidden = false;
      $('hw-search').setAttribute('aria-expanded', 'true');
      if (active >= 0) $('hw-search').setAttribute('aria-activedescendant', 'hw-opt-' + active); else $('hw-search').removeAttribute('aria-activedescendant');
    }
    function close() {
      $('hw-options').hidden = true; active = -1;
      $('hw-search').setAttribute('aria-expanded', 'false'); $('hw-search').removeAttribute('aria-activedescendant');
    }
    function pick(id) {
      if (id && picked.indexOf(id) === -1) picked.push(id);
      $('hw-search').value = ''; active = -1;
      render(); list();
    }

    $('hw-search').addEventListener('focus', list);
    $('hw-search').addEventListener('input', function () { active = 0; list(); });
    $('hw-search').addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); if ($('hw-options').hidden) list(); active = Math.min(active + 1, shown.length - 1); list(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, 0); list(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (shown[active]) pick(shown[active].id); else if (shown.length === 1) pick(shown[0].id); }
      else if (e.key === 'Escape') { if (!$('hw-options').hidden) { e.preventDefault(); close(); } }
      else if (e.key === 'Backspace' && !this.value && picked.length) { picked.pop(); render(); }
    });
    // mousedown, not click, so the search box keeps focus
    $('hw-options').addEventListener('mousedown', function (e) {
      var li = e.target.closest('[data-pick]');
      e.preventDefault();
      if (li) pick(li.dataset.pick);
    });
    $('hw-search').addEventListener('blur', function () { setTimeout(close, 120); });
    $('hw-students').addEventListener('click', function (e) {
      var b = e.target.closest('[data-unpick]');
      if (!b) return;
      picked = picked.filter(function (id) { return id !== b.dataset.unpick; });
      render(); $('hw-search').focus();
    });
    $('hw-add-mine').addEventListener('click', function () {
      mine().forEach(function (p) { if (picked.indexOf(p.id) === -1) picked.push(p.id); });
      render();
    });
    return { render: render, clear: function () { picked = []; $('hw-search').value = ''; close(); render(); },
      picked: function () { return picked.slice(); }, add: function (ids) { ids.forEach(function (id) { if (picked.indexOf(id) < 0) picked.push(id); }); render(); } };
  })();

  // --- The worksheet: picked from the tutor library or from what a student already has, or your own file ------
  var HwFile = (function () {
    var chosen = null, path = '', shown = [];
    function isOpen() { return !$('hw-res-box').hidden; }
    function toggle(on) { $('hw-res-box').hidden = !on; $('hw-res').setAttribute('aria-expanded', String(on)); $('hw-res').textContent = on ? 'Close' : chosen ? 'Choose a different one' : 'Choose from resources'; if (on) draw(); }
    function fromLibrary(f) { return { id: f.id, title: f.title, where: (function (l) { return f.title.indexOf(l) === 0 ? Bank.leaf(Bank.parentOf(f.folder)) : l; })(Bank.leaf(f.folder)), path: f.file_path, name: f.file_name }; }
    // What the picked students already have in Resources, newest first. Slides aren't homework, so they're left out.
    function already() {
      var ids = HwPick.picked(), seen = {};
      return D.resources.filter(function (r) {
        var key = r.library_id || r.id, f = r.library_id && Bank.file(r.library_id);
        if (!r.file_path || ids.indexOf(r.student_id) < 0 || seen[key] || (r.library_id && !(f && Bank.isWork(f)))) return false;
        return (seen[key] = true);
      }).slice(0, 6).map(function (r) { return { id: r.library_id || r.id, title: r.title, where: r.folder || subjectName(r.subject), path: r.file_path, name: r.file_name }; });
    }
    function rowsHtml(list) {
      return list.map(function (f) {
        shown.push(f);
        return '<div class="hw-res-row"><button type="button" class="hw-res-use" data-hw-use="' + (shown.length - 1) + '"><strong>' + esc(f.title) + '</strong><span class="portal-muted portal-small">' + esc(f.where) + '</span></button>' +
          '<button type="button" class="text-button" data-hw-look="' + esc(f.path) + '" aria-label="' + esc('Look at ' + f.title) + '">Look</button></div>';
      }).join('');
    }
    function draw() {
      $('hw-chosen').hidden = !chosen;
      $('hw-chosen').innerHTML = chosen ? '<span class="token">' + esc(chosen.name || chosen.title) + '<button type="button" data-hw-drop aria-label="Take the worksheet off">&times;</button></span>' +
        '<button type="button" class="text-button" data-hw-look="' + esc(chosen.path) + '">Look</button>' : '';
      if (!isOpen()) return;
      var words = $('hw-res-search').value.trim().toLowerCase().split(/\s+/).filter(Boolean), work = Bank.work(), html = '';
      shown = [];
      if (words.length) {
        var hits = work.filter(function (f) { var hay = (f.title + ' ' + f.folder + ' ' + (f.section || '')).toLowerCase(); return words.every(function (w) { return hay.indexOf(w) >= 0; }); });
        // "p4" should find P4 before P40
        hits.sort(function (a, b) { return (b.title.toLowerCase().split(/[\s:]/)[0] === words[0]) - (a.title.toLowerCase().split(/[\s:]/)[0] === words[0]); });
        html = hits.length ? rowsHtml(hits.slice(0, 30).map(fromLibrary)) + (hits.length > 30 ? '<p class="portal-muted portal-small">' + (hits.length - 30) + ' more: keep typing to narrow it down.</p>' : '')
          : '<p class="portal-muted">Nothing in the library matches that.</p>';
      } else {
        var mine = path ? [] : already();
        if (mine.length) html += '<h4>Already shared with ' + esc(HwPick.picked().map(function (id) { return firstName(nameOf(id)); }).join(', ')) + '</h4>' + rowsHtml(mine);
        if (path) html += '<button type="button" class="text-button" data-hw-go="' + esc(Bank.parentOf(path)) + '">&larr; Back</button><h4>' + esc(path.split('/').join(' / ')) + '</h4>';
        else html += '<h4>Tutor library</h4>';
        // A folder with one worksheet in it is a lesson, so show the worksheet itself. The rest are folders to open.
        var folders = {}, here = [];
        work.filter(function (f) { return Bank.inside(f.folder, path); }).forEach(function (f) {
          var rest = path ? f.folder.slice(path.length + 1) : f.folder, next = rest.split('/')[0];
          if (!rest) here.push(f); else (folders[(path ? path + '/' : '') + next] = folders[(path ? path + '/' : '') + next] || []).push(f);
        });
        var open = [];
        Object.keys(folders).forEach(function (k) { if (folders[k].length === 1 && folders[k][0].folder === k) here.push(folders[k][0]); else open.push(k); });
        here.sort(function (a, b) { return a.position - b.position || Bank.compare(a.title, b.title); });
        open.sort(Bank.compare);
        html += (open.length ? '<div class="hw-res-folders">' + open.map(function (k) { return '<button type="button" class="lib-chip" data-hw-go="' + esc(k) + '">' + esc(Bank.leaf(k)) + ' (' + folders[k].length + ')</button>'; }).join('') + '</div>' : '') +
          rowsHtml(here.map(fromLibrary)) + (!open.length && !here.length ? '<p class="portal-muted">No homework in the library yet.</p>' : '');
      }
      $('hw-res-list').innerHTML = html;
    }
    var filled = '';   // the title we put in, so picking again can change it but never what you typed
    function choose(f) {
      chosen = f; $('hw-file').value = '';
      var t = $('hw-title-input');
      if (!t.value.trim() || t.value === filled) t.value = filled = f.title.replace(/: homework$/i, '');
      toggle(false); draw();
    }
    function clear() { chosen = null; path = ''; filled = ''; $('hw-res-search').value = ''; toggle(false); draw(); }
    $('hw-res').addEventListener('click', function () { toggle(!isOpen()); if (isOpen()) $('hw-res-search').focus(); });
    $('hw-res-search').addEventListener('input', draw);
    $('hw-res-search').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); if (this.value.trim() && shown[0]) { choose(shown[0]); $('hw-res').focus(); } }
      else if (e.key === 'Escape') { e.preventDefault(); toggle(false); $('hw-res').focus(); }
    });
    $('hw-file').addEventListener('change', function () { if (this.files.length) { chosen = null; toggle(false); draw(); } });
    $('hw-form').addEventListener('click', function (e) {
      var b;
      if ((b = e.target.closest('[data-hw-use]'))) { choose(shown[+b.dataset.hwUse]); $('hw-res').focus(); }
      else if ((b = e.target.closest('[data-hw-go]'))) { path = b.dataset.hwGo; draw(); $('hw-res-list').scrollTop = 0; $('hw-res-search').focus(); }
      else if ((b = e.target.closest('[data-hw-look]'))) Bank.look(b, b.dataset.hwLook);
      else if (e.target.closest('[data-hw-drop]')) { chosen = null; toggle(false); draw(); $('hw-res').focus(); }
    });
    // From the library's Share panel: the form opens with the worksheet and the students already filled in
    function start(f, ids) {
      openTab('homework'); $('hw-new').open = true; say($('hw-form'), '');
      var s = Bank.subjectOf(f.folder);
      if (s !== 'maths' && $('hw-subject').value !== s) $('hw-subject').value = s;
      HwPick.add(ids); choose(fromLibrary(f));
      $('hw-new').scrollIntoView({ block: 'start' }); $('hw-due').focus({ preventScroll: true });
    }
    // The homework gets its own copy, so it stays put if the library file is changed or removed later
    function copyTo(to) {
      var store = client.storage.from(BUCKET), from = chosen.path;
      return store.copy(from, to).then(function (res) {
        if (!res.error) return to;
        return store.download(from).then(function (d) {
          if (d.error) throw d.error;
          return store.upload(to, d.data, { upsert: false, contentType: d.data.type || undefined });
        }).then(function (up) { if (up.error) throw up.error; return to; });
      });
    }
    return { draw: draw, clear: clear, start: start, copyTo: copyTo, chosen: function () { return chosen; } };
  })();

  $('hw-subject').addEventListener('change', function () { StaffViews.homeworkForm(); });
  $('hw-self').addEventListener('input', function () { $('hw-self-more').hidden = !$('hw-self').value.trim(); });

  $('hw-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var form = e.target;
    var title = $('hw-title-input').value.trim(), due = $('hw-due').value, subject = $('hw-subject').value;
    var file = $('hw-file').files[0], picked = file ? null : HwFile.chosen();
    var selfQs = $('hw-self').value.trim();
    var answersText = selfQs ? $('hw-answers-text').value.trim() : '';
    var answersFile = selfQs ? $('hw-answers-file').files[0] : null;
    var chosen = Array.prototype.map.call($('hw-students').querySelectorAll('input:checked'), function (i) { return i.value; });
    if (!title || !due) return say(form, 'Add a title and a due date.', 'error');
    if (!chosen.length) return say(form, 'Choose at least one student.', 'error');
    busy(form, true); say(form, 'Setting homework…');
    var hw;
    client.from('homework').insert({
      subject: subject, title: title, instructions: $('hw-instructions').value.trim(), due_date: due,
      self_mark_questions: selfQs, answers_when: $('hw-answers-when').value,
    }).select().single().then(function (res) {
      hw = check(res);
      var name = file ? file.name : picked && (picked.name || picked.title), to = name && 'homework/' + hw.id + '/' + safeFileName(name);
      return name ? (file ? upload(to, file) : HwFile.copyTo(to)).then(function (path) {
        return client.from('homework').update({ attachment_path: path, attachment_name: storedName(path, name) }).eq('id', hw.id).then(check);
      }) : null;
    }).then(function () {
      if (!answersText && !answersFile) return null;
      var up = answersFile ? upload('answers/' + hw.id + '/' + safeFileName(answersFile.name), answersFile) : Promise.resolve(null);
      return up.then(function (path) {
        return client.from('homework_answers').insert({ homework_id: hw.id, answers: answersText, file_path: path, file_name: path ? storedName(path, answersFile.name) : null }).then(check);
      });
    }).then(function () {
      // Assigning it last means students are told once the worksheet is there to download.
      return client.from('homework_students').insert(chosen.map(function (id) { return { homework_id: hw.id, student_id: id }; })).then(check);
    }).then(function () {
      busy(form, false);
      form.reset();
      $('hw-self-more').hidden = true;
      HwFile.clear();
      HwPick.clear();
      say(form, 'Homework set. ' + (chosen.length === 1 ? 'Your student has' : 'Your students have') + ' been told.', 'success');
      return refresh();
    }).catch(function (err) {
      busy(form, false);
      say(form, friendly(err), 'error');
    });
  });

  // Saving a mark (from To mark or from Homework)
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form.classList.contains('mark-form')) return;
    e.preventDefault();
    var id = form.dataset.id;
    var change = {
      mark: form.querySelector('[id^="mark-"]').value.trim() || null,
      feedback: form.querySelector('[id^="fb-"]').value.trim() || null,
      marked_at: new Date().toISOString(),
    };
    var selfBox = form.querySelector('[id^="selfmark-"]');
    if (selfBox) change.self_mark = selfBox.value.trim() || null;
    busy(form, true); say(form, 'Saving…');
    client.from('submissions').update(change).eq('id', id).select().single().then(function (res) {
      busy(form, false);
      if (res.error) return say(form, friendly(res.error), 'error');
      return refresh().then(function () {
        var again = document.querySelector('.mark-form[data-id="' + id + '"]');
        if (again && tab === 'homework') say(again, 'Saved. Your student has been told.', 'success');
      });
    });
  });

  // Changing a due date
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form.classList.contains('due-form')) return;
    e.preventDefault();
    var due = form.querySelector('input').value;
    if (!due) return;
    busy(form, true);
    client.from('homework').update({ due_date: due }).eq('id', form.dataset.id).then(function (res) {
      busy(form, false);
      if (res.error) return say(form, friendly(res.error), 'error');
      refresh();
    });
  });

  document.addEventListener('click', function (e) {
    var b = e.target.closest('.hw-delete');
    if (!b) return;
    if (b.dataset.confirm !== 'yes') {
      b.dataset.confirm = 'yes';
      b.textContent = 'Click again to delete it, and everything handed in for it';
      return;
    }
    var hw = homeworkById(b.closest('details').dataset.id);
    var paths = [];
    if (hw.attachment_path) paths.push(hw.attachment_path);
    var ans = D.answers[hw.id];
    if (ans && ans.file_path) paths.push(ans.file_path);
    D.submissions.forEach(function (s) {
      if (s.homework_id === hw.id) (s.files || []).forEach(function (f) { paths.push(f.path); });
    });
    client.from('homework').delete().eq('id', hw.id).then(function (res) {
      if (res.error) return alertInline(b, friendly(res.error));
      if (paths.length) client.storage.from(BUCKET).remove(paths);
      refresh();
    });
  });

  $('t-messages').addEventListener('click', function (e) {
    var item = e.target.closest('.inbox-item');
    if (item) { Threads.open = item.dataset.student; renderTab('messages'); return; }
    if (e.target.closest('.inbox-back')) { Threads.open = null; renderTab('messages'); }
  });

  document.addEventListener('click', function (e) {
    var b = e.target.closest('.student-message');
    if (b) { Threads.open = b.dataset.student; openTab('messages'); }
  });

  // Add a student who didn't book through the website: makes their login and fills in their card
  var PRICE = { 'KS3 Maths': 25, 'GCSE Maths': 25, 'GCSE Further Maths': 27.5, 'A-level Maths': 30, 'A-level Further Maths': 35,
    'GCSE Biology': 25, 'GCSE Chemistry': 25, 'GCSE Physics': 25, 'GCSE Combined Science': 25, 'A-level Physics': 30 };
  function setUpAddStudent() {
    $('add-tutor').innerHTML = staffList().map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === me.id ? ' selected' : '') + '>' + esc(p.full_name || p.email) + '</option>'; }).join('');
  }
  $('add-subject').addEventListener('change', function () { $('add-price').value = PRICE[this.value] || ''; });
  $('add-student-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var form = this, price = $('add-price').value.trim();
    if (!$('add-name').value.trim() || !$('add-login').value.trim() || !$('add-subject').value) return say(form, 'Add their name, a login email and what they\'re studying.', 'error');
    if (price && !(+price >= 0 && +price <= 1000)) return say(form, 'The price should be a number of pounds, like 25.', 'error');
    busy(form, true); say(form, 'Setting it up…');
    Intros.acctCall({ action: 'add', name: $('add-name').value.trim(), login_email: $('add-login').value.trim(), subject: $('add-subject').value, year_group: $('add-year').value.trim(),
      exam_board: $('add-board').value, tutor_id: $('add-tutor').value, pence: price ? Math.round(+price * 100) : null,
      parent_name: $('add-pname').value.trim(), parent_email: $('add-pemail').value.trim(), notes: $('add-notes').value.trim() }).then(function (r) {
      var name = $('add-name').value.trim();
      form.reset(); setUpAddStudent(); busy(form, false); say(form, '');
      $('add-done').innerHTML = '<div class="acct-ready"><p><strong>' + esc(name) + '\'s account is ready.</strong></p><p><span class="portal-muted portal-small">Login email</span> <strong>' + esc(r.email) + '</strong></p>' +
        '<p><span class="portal-muted portal-small">Password</span> <strong class="acct-pw">' + esc(r.password) + '</strong></p>' +
        '<p class="portal-muted portal-small">Write this down now: it isn\'t shown again. Nothing has been emailed. Send it with your welcome message, then add their weekly lesson in Lessons.</p></div>';
      return refresh();
    }).catch(function (err) { busy(form, false); say(form, err.message, 'error'); });
  });

  $('staff-students').addEventListener('click', function (e) {
    var w = e.target.closest('[data-stu-whose]');
    if (!w) return;
    StudentsView.whose = w.dataset.stuWhose;
    renderTab('students', true);
  });

  $('staff-students').addEventListener('submit', function (e) {
    if (!e.target.classList.contains('student-form')) return;   // the past papers on the card save themselves
    e.preventDefault();
    var form = e.target, id = form.dataset.id;
    var update = { full_name: form.querySelector('.name-input').value.trim() };
    var isStudent = !!form.querySelector('.tutor-select');
    if (isStudent) {
      var email = form.querySelector('.parent-email').value.trim();
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { unfold(form.querySelector('.parent-email')); return say(form, 'That parent email doesn\'t look right.', 'error'); }
      update.subjects = Array.prototype.map.call(form.querySelectorAll('.chips:not(.also-tutors) input:checked'), function (i) { return i.value; });
      update.tutor_id = form.querySelector('.tutor-select').value || null;
      if (form.querySelector('.also-tutors')) {
        // Taking the main tutor off a shared student makes the next one the main tutor
        var also = Array.prototype.map.call(form.querySelectorAll('.also-tutors input:checked'), function (i) { return i.value; }).filter(function (x) { return x !== update.tutor_id; });
        if (!update.tutor_id && also.length) update.tutor_id = also.shift();
        update.also_tutors = also;
      }
      update.parent_name = form.querySelector('.parent-name').value.trim();
      update.parent_email = email;
      update.parent_updates = form.querySelector('.parent-updates').checked && !!email;
      var rate = form.querySelector('.rate-input:not(.free-input)').value.trim();
      if (rate && !(+rate >= 0 && +rate <= 1000)) return say(form, 'The price per hour should be a number of pounds, like 25.', 'error');
      update.hourly_rate_pence = rate ? Math.round(+rate * 100) : null;
      // Only when it was changed here: a lesson may have used one up since the page was opened
      var free = form.querySelector('.free-input');
      if (free.value.trim() !== free.dataset.was) {
        if (!/^\d+$/.test(free.value.trim()) || +free.value > 20) return say(form, 'Free lessons owed should be a whole number from 0 to 20.', 'error');
        update.free_lessons = +free.value;
      }
    }
    if (form.querySelector('.teaches')) update.subjects = Array.prototype.map.call(form.querySelectorAll('.teaches input:checked'), function (i) { return i.value; });
    var role = form.querySelector('.role-select');
    if (role) update.role = role.value;
    busy(form, true); say(form, 'Saving…');
    client.from('profiles').update(update).eq('id', id).select().single().then(function (res) {
      check(res);
      if (!isStudent) return null;
      var notes = form.querySelector('.tutor-notes').value;
      var old = by(D.notes, 'student_id', id)[0];
      if ((old ? old.notes : '') === notes) return null;
      return client.from('tutor_notes').upsert({ student_id: id, notes: notes, updated_by: me.id, updated_at: new Date().toISOString() }, { onConflict: 'student_id' }).then(check);
    }).then(function () {
      busy(form, false);
      return refresh().then(function () {
        var again = document.querySelector('.student-form[data-id="' + id + '"]');
        var left = isStudent ? (D.lessons || []).filter(function (l) { return l.student_id === id && l.status === 'active' && teamOf(profileOf(id)).indexOf(l.tutor_id) < 0; })[0] : null;
        if (again) say(again, 'Saved.' + (left ? ' Their weekly lesson is still with ' + firstName(nameOf(left.tutor_id)) + '. In Lessons, open "Weekly lessons", then More and Change, to move it.' : ''), 'success');
      });
    }).catch(function (err) {
      busy(form, false);
      say(form, friendly(err), 'error');
    });
  });

  $('res-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var form = e.target;
    var title = $('res-title-input').value.trim(), file = $('res-file').files[0], folder = Library.clean($('res-folder').value);
    if (!title || !file) return say(form, 'Add a title and choose a file.', 'error');
    busy(form, true); say(form, 'Uploading…');
    client.from('resources').insert({
      subject: $('res-subject').value, title: title,
      description: $('res-description').value.trim(),
      student_id: $('res-student').value || null,
      folder: folder,
    }).select().single().then(function (res) {
      var r = check(res);
      return upload('resources/' + r.id + '/' + safeFileName(file.name), file).then(function (path) {
        return client.from('resources').update({ file_path: path, file_name: storedName(path, file.name) }).eq('id', r.id).then(check);
      });
    }).then(function () {
      busy(form, false);
      form.reset();
      say(form, 'Shared' + (folder ? ' into ' + folder.split('/').join(' / ') : '') + '.', 'success');
      Library.open(folder);
      return refresh();
    }).catch(function (err) {
      busy(form, false);
      say(form, friendly(err), 'error');
    });
  });

  $('staff-resources').addEventListener('click', function (e) {
    var b = e.target.closest('.res-delete');
    if (!b) return;
    if (b.dataset.confirm !== 'yes') { b.dataset.confirm = 'yes'; b.textContent = 'Click again to remove'; return; }
    var r = by(D.resources, 'id', b.closest('.res-card').dataset.id)[0];
    client.from('resources').delete().eq('id', r.id).then(function (res) {
      if (res.error) return alertInline(b, friendly(res.error));
      if (r.file_path && !r.library_id) client.storage.from(BUCKET).remove([r.file_path]); // a library file stays in the library
      refresh();
    });
  });
})();
