// Booking page: step 1, pick a time for the free intro call; step 2, the family's details; then it is booked.
// Free times come from the student area database (Supabase). The website can only see which times are
// free, never who is free or anyone else's booking.
(function () {
  'use strict';

  var SUPABASE_URL = 'https://ebakrrsdpwuhcdouiyep.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_Cphe2mLKw0igMh6O4Iqang_aR4lArXg';
  var TZ = 'Europe/London';
  var DAYS = 21;

  var form = document.querySelector('form[data-booking]');
  var step = document.getElementById('slot-step');
  if (!form || !step) return;

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var els = {
    soonest: $('[data-soonest]', step), soonestWhen: $('[data-soonest-when]', step),
    range: $('[data-range]', step), prev: $('[data-prev]', step), next: $('[data-next]', step),
    days: $('[data-days]', step), times: $('[data-times]', step),
    chosen: $('[data-chosen]', step), cont: $('[data-continue]', step), none: $('[data-none]', step),
    status: $('.form-status', step),
    banner: $('[data-chosen-banner]', form), bannerLabel: $('[data-chosen-label]', form), bannerWhen: $('[data-chosen-when]', form),
    change: $('[data-change]', form), submit: $('[data-submit]', form), formStatus: $('.form-status', form),
  };

  var slots = [], byDay = {}, dayKeys = [], week = 0, day = null, chosen = null, noTime = false, busy = false, loaded = null;
  var wanted = +new URLSearchParams(location.search).get('at') || null;

  // ---- Dates in UK time ----
  function parts(d, opts) {
    var out = {};
    new Intl.DateTimeFormat('en-GB', Object.assign({ timeZone: TZ }, opts)).formatToParts(d).forEach(function (p) { out[p.type] = p.value; });
    return out;
  }
  function ukKey(d) { var p = parts(d, { year: 'numeric', month: '2-digit', day: '2-digit' }); return p.year + '-' + p.month + '-' + p.day; }
  function ukHour(d) { return +parts(d, { hour: '2-digit', hourCycle: 'h23' }).hour; }
  function time(d) {
    var p = parts(d, { hour: 'numeric', minute: '2-digit', hour12: true });
    return p.hour + ':' + p.minute + (p.dayPeriod || '').toLowerCase().replace(/\s|\./g, '');
  }
  function keyDate(key) { var a = key.split('-'); return new Date(Date.UTC(+a[0], a[1] - 1, +a[2], 12)); }
  function fmt(key, o) { return new Intl.DateTimeFormat('en-GB', Object.assign({ timeZone: 'UTC' }, o)).format(keyDate(key)); }
  function dayName(key, long) { return fmt(key, { weekday: long ? 'long' : 'short' }); }
  function dayNum(key) { return String(+key.slice(8)); }
  function month(key, long) { return fmt(key, { month: long ? 'long' : 'short' }); }
  function relative(key) {
    var today = ukKey(new Date()), t = keyDate(today);
    t.setUTCDate(t.getUTCDate() + 1);
    return key === t.toISOString().slice(0, 10) ? 'Tomorrow' : '';
  }
  function longWhen(d) { var k = ukKey(d); return dayName(k, true) + ' ' + dayNum(k) + ' ' + month(k, true) + ' at ' + time(d); }
  function shortWhen(d) { var k = ukKey(d); return (relative(k) || dayName(k)) + ' ' + dayNum(k) + ' ' + month(k) + ', ' + time(d); }

  function say(el, msg, kind) { el.textContent = msg || ''; el.className = 'form-status' + (kind ? ' is-' + kind : ''); }

  function rpc(name, body) {
    return fetch(SUPABASE_URL + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (data) {
        if (!r.ok) { var e = new Error((data && data.message) || 'Something went wrong.'); e.code = data && data.code; throw e; }
        return data;
      });
    });
  }

  // ---- Step 1: times ----
  function load() {
    els.times.innerHTML = '<p class="slot-empty">Loading free times…</p>';
    return rpc('intro_slots', { p_days: DAYS }).then(function (rows) {
      slots = (rows || []).map(function (r) { return new Date(r.starts_at); });
      byDay = {};
      slots.forEach(function (d) { (byDay[ukKey(d)] = byDay[ukKey(d)] || []).push(d); });
      var today = ukKey(new Date());
      dayKeys = [];
      for (var i = 0; i < DAYS; i++) { var d = keyDate(today); d.setUTCDate(d.getUTCDate() + i); dayKeys.push(d.toISOString().slice(0, 10)); }
      if (chosen && !slots.some(function (s) { return s.getTime() === chosen.getTime(); })) chosen = null;
      // "Next free call" on the other pages links here with its time, which is picked already if it's still free
      if (wanted) { chosen = slots.filter(function (s) { return s.getTime() === wanted; })[0] || chosen; wanted = null; }
      // Open on the day of the chosen time, or the first day with a free time.
      var startKey = chosen ? ukKey(chosen) : (slots[0] ? ukKey(slots[0]) : dayKeys[0]);
      week = Math.max(0, Math.floor(dayKeys.indexOf(startKey) / 7));
      day = startKey;
      render();
    }).catch(function () {
      els.times.innerHTML = '<p class="slot-empty">We couldn\'t load the free times just now. Choose "None of these times work" below and we\'ll find a time with you.</p>';
    });
  }

  function render() {
    var keys = dayKeys.slice(week * 7, week * 7 + 7);
    var pages = Math.ceil(dayKeys.length / 7);
    els.prev.disabled = week === 0;
    els.next.disabled = week >= pages - 1;
    var a = keys[0], b = keys[keys.length - 1];
    els.range.textContent = month(a) === month(b) ? dayNum(a) + ' to ' + dayNum(b) + ' ' + month(a, true) : dayNum(a) + ' ' + month(a) + ' to ' + dayNum(b) + ' ' + month(b);
    if (keys.indexOf(day) < 0) day = keys.filter(function (k) { return (byDay[k] || []).length; })[0] || keys[0];

    // Soonest available, as a one-tap shortcut
    if (slots.length) { els.soonest.hidden = false; els.soonestWhen.textContent = shortWhen(slots[0]); } else els.soonest.hidden = true;

    els.days.innerHTML = '';
    keys.forEach(function (k) {
      var n = (byDay[k] || []).length;
      var b2 = document.createElement('button');
      b2.type = 'button';
      b2.className = 'slot-day' + (k === day ? ' is-selected' : '') + (chosen && ukKey(chosen) === k ? ' has-chosen' : '');
      b2.disabled = !n;
      b2.setAttribute('aria-pressed', k === day ? 'true' : 'false');
      b2.setAttribute('aria-label', dayName(k, true) + ' ' + dayNum(k) + ' ' + month(k, true) + (n ? ', ' + n + ' free times' : ', no free times'));
      b2.innerHTML = '<span class="slot-dow"></span><span class="slot-num"></span><span class="slot-count"></span>';
      b2.children[0].textContent = k === keys[0] && k === ukKey(new Date()) ? 'Today' : relative(k) ? 'Tmrw' : dayName(k);
      b2.children[1].textContent = dayNum(k);
      b2.children[2].textContent = n ? n + ' free' : 'Full';
      b2.addEventListener('click', function () { day = k; render(); });
      els.days.appendChild(b2);
    });

    els.times.innerHTML = '';
    var free = byDay[day] || [];
    if (!slots.length) {
      els.times.innerHTML = '<p class="slot-empty">There are no free times online right now. Choose "None of these times work" below and we\'ll find a time with you.</p>';
    } else if (!free.length) {
      els.times.innerHTML = '<p class="slot-empty">No free times on this day. Try another day.</p>';
    } else {
      var head = document.createElement('p');
      head.className = 'slot-dayhead';
      head.textContent = dayName(day, true) + ' ' + dayNum(day) + ' ' + month(day, true);
      els.times.appendChild(head);
      [['Morning', 0, 12], ['Afternoon', 12, 17], ['Evening', 17, 24]].forEach(function (g) {
        var inGroup = free.filter(function (d) { var h = ukHour(d); return h >= g[1] && h < g[2]; });
        if (!inGroup.length) return;
        var wrap = document.createElement('div');
        wrap.className = 'slot-group';
        wrap.setAttribute('role', 'group');
        wrap.setAttribute('aria-label', g[0]);
        wrap.innerHTML = '<p class="slot-group-label"></p><div class="slot-list"></div>';
        wrap.firstChild.textContent = g[0];
        inGroup.forEach(function (d) {
          var t = document.createElement('button');
          t.type = 'button';
          var on = chosen && chosen.getTime() === d.getTime();
          t.className = 'slot' + (on ? ' is-chosen' : '');
          t.setAttribute('aria-pressed', on ? 'true' : 'false');
          t.setAttribute('aria-label', longWhen(d));
          t.textContent = time(d);
          t.addEventListener('click', function () { pick(d); });
          wrap.lastChild.appendChild(t);
        });
        els.times.appendChild(wrap);
      });
    }

    els.chosen.innerHTML = chosen ? '<span>Your call</span> <strong></strong>' : 'Choose a day, then a time';
    if (chosen) els.chosen.querySelector('strong').textContent = longWhen(chosen);
    els.chosen.classList.toggle('is-set', !!chosen);
    els.cont.disabled = !chosen;
    step.classList.toggle('has-chosen', !!chosen);
  }

  function pick(d) { chosen = d; say(els.status, ''); render(); }

  // ---- Step 2: details ----
  function toDetails(withoutTime) {
    noTime = !!withoutTime;
    step.hidden = true;
    form.hidden = false;
    els.banner.classList.toggle('is-none', noTime);
    els.bannerLabel.textContent = noTime ? 'No time picked' : 'Your call';
    els.bannerWhen.textContent = noTime ? 'We\'ll get in touch to find a time' : longWhen(chosen) + ' (UK time)';
    els.change.textContent = noTime ? 'Pick a time instead' : 'Change time';
    els.submit.textContent = noTime ? 'Send my details' : 'Confirm my free intro call';
    say(els.formStatus, '');
    $('#book-window').scrollIntoView({ behavior: 'smooth', block: 'start' });
    var first = form.querySelector('input:not(.trap), select, textarea');
    if (first) setTimeout(function () { first.focus({ preventScroll: true }); }, 350);
  }
  function toTimes(msg) {
    form.hidden = true;
    step.hidden = false;
    if (msg) say(els.status, msg, 'error');
    $('#book-window').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  els.prev.addEventListener('click', function () { if (week > 0) { week--; day = null; render(); } });
  els.next.addEventListener('click', function () { week++; day = null; render(); });
  els.soonest.addEventListener('click', function () { if (slots[0]) { week = Math.floor(dayKeys.indexOf(ukKey(slots[0])) / 7); day = ukKey(slots[0]); pick(slots[0]); } });
  els.cont.addEventListener('click', function () { if (chosen) toDetails(false); });
  els.none.addEventListener('click', function () { toDetails(true); });
  els.change.addEventListener('click', function () { toTimes(); });

  // ---- Sending ----
  function sendToInbox(fields, extra) {
    var cfg = window.PMTForms;
    if (!cfg || !cfg.key) return Promise.resolve();
    var data = { access_key: cfg.key, subject: extra.subject, from_name: 'Prime Maths Tutoring website' };
    Object.keys(fields).forEach(function (k) { if (fields[k] !== '') data[k] = fields[k]; });
    data['Booked time'] = extra.when;
    return fetch('https://api.web3forms.com/submit', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(data)
    }).then(function (r) { return r.json(); }).then(function (r) { if (!r.success) throw new Error(r.message); });
  }

  function icsDate(d) { return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }
  function setName(thanks, fields) {
    var first = (fields["Student's first name"] || '').split(/\s+/)[0];
    thanks.querySelectorAll('[data-name]').forEach(function (n) { n.textContent = first ? ', ' + first : ''; });
  }
  function reveal(thanks) {
    $('#book-window').hidden = true;
    thanks.hidden = false;
    thanks.focus({ preventScroll: true });
    thanks.scrollIntoView({ behavior: 'smooth', block: 'center' });
    form.reset();
  }
  function showBooked(fields, when, result) {
    var thanks = document.getElementById('thanks');
    var end = new Date(when.getTime() + 30 * 60000);
    var title = 'Free intro call with Prime Maths Tutoring';
    var link = result && result.meet_link;
    var details = (link ? 'Join on Google Meet: ' + link + '\n\n' : 'We\'ll email the Google Meet link before the call.\n\n') +
      'Questions or need to move it? Email hello@primemathstutoring.co.uk';
    setName(thanks, fields);
    thanks.querySelector('[data-when]').textContent = longWhen(when) + ' (UK time)';
    thanks.querySelector('[data-who]').textContent = result && result.tutor ? result.tutor : 'Your tutor';
    var join = thanks.querySelector('[data-join]');
    if (link) { join.href = link; join.hidden = false; } else join.hidden = true;
    thanks.querySelector('[data-link-note]').hidden = !!link;
    thanks.querySelector('[data-gcal]').href = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(title) +
      '&dates=' + icsDate(when) + '/' + icsDate(end) + '&details=' + encodeURIComponent(details) + (link ? '&location=' + encodeURIComponent(link) : '');
    var ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Prime Maths Tutoring//Booking//EN', 'BEGIN:VEVENT',
      'UID:' + ((result && result.id) || Date.now()) + '@primemathstutoring.co.uk', 'DTSTAMP:' + icsDate(new Date()),
      'DTSTART:' + icsDate(when), 'DTEND:' + icsDate(end), 'SUMMARY:' + title,
      'DESCRIPTION:' + details.replace(/\n/g, '\\n'), link ? 'LOCATION:' + link : '', 'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).join('\r\n');
    thanks.querySelector('[data-ics]').href = 'data:text/calendar;charset=utf-8,' + encodeURIComponent(ics);
    thanks.querySelector('[data-booked]').hidden = false;
    thanks.querySelector('[data-unbooked]').hidden = true;
    reveal(thanks);
  }
  function showSent(fields) {
    var thanks = document.getElementById('thanks');
    setName(thanks, fields);
    thanks.querySelector('[data-booked]').hidden = true;
    thanks.querySelector('[data-unbooked]').hidden = false;
    reveal(thanks);
  }

  function meetLink(id) {
    if (!id) return Promise.resolve(null);
    var timer = new Promise(function (res) { setTimeout(function () { res(null); }, 8000); });
    var ask = fetch(SUPABASE_URL + '/functions/v1/google-meet', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'intro', id: id })
    }).then(function (r) { return r.ok ? r.json() : {}; }).then(function (d) { return (d && d.meet_link) || null; }).catch(function () { return null; });
    return Promise.race([ask, timer]);
  }

  // Called by site.js once the details form is filled in correctly.
  function submit(fields) {
    if (busy) return;
    busy = true;
    els.submit.disabled = true;
    if (noTime || !chosen) {
      say(els.formStatus, 'Sending…');
      sendToInbox(fields, { subject: 'New booking (no time picked): free intro session', when: 'None of the times worked. Please get in touch.' })
        .then(function () { busy = false; els.submit.disabled = false; showSent(fields); })
        .catch(function () { busy = false; els.submit.disabled = false; say(els.formStatus, 'Sorry, that didn\'t send. Please try again, or email hello@primemathstutoring.co.uk.', 'error'); });
      return;
    }
    var when = chosen;
    say(els.formStatus, 'Booking your call…');
    rpc('book_intro', { p: {
      starts_at: when.toISOString(),
      student_name: fields["Student's first name"] || '', parent_name: fields['Parent or guardian'] || '',
      email: fields.email || '', phone: fields.Phone || '', year_group: fields['Year group'] || '',
      subject: fields.Subject || '', exam_board: fields['Exam board'] || '',
      grades: fields['Current and target grade'] || '', notes: [fields['Also interested in'] ? 'Also interested in: ' + fields['Also interested in'] : '', fields['Anything else'] || ''].filter(Boolean).join('\n')
    } }).then(function (result) {
      // A copy to the inbox as well, so nothing is missed.
      sendToInbox(fields, { subject: 'Intro booked: ' + longWhen(when), when: longWhen(when) + ' (UK time)' }).catch(function () {});
      say(els.formStatus, 'Booked. Making your Google Meet link…');
      // Ask for this call's own Google Meet link (made on the school calendar). If it's slow or Google
      // isn't connected, fall back to the tutor's own link, or to emailing it.
      return meetLink(result && result.id).then(function (link) {
        if (link) result.meet_link = link;
        busy = false; els.submit.disabled = false;
        showBooked(fields, when, result);
      });
    }).catch(function (err) {
      busy = false; els.submit.disabled = false;
      if (err.code === 'P0002') {
        // Someone else took the time while they were typing. Their details stay filled in.
        chosen = null;
        load();
        toTimes('Sorry, that time has just been taken. Please pick another. Your details are saved.');
      } else say(els.formStatus, err.message || 'Sorry, that didn\'t work. Please try again.', 'error');
    });
  }

  window.PMTBooking = { next: submit, submit: submit };
  loaded = load();
})();
