// Booking page, step 2: pick a time for the free intro call.
// Free times come from the student area database (Supabase). The website can only see which times are
// free, never who is free or anyone else's booking. Picking a time books it straight away.
(function () {
  'use strict';

  var SUPABASE_URL = 'https://ebakrrsdpwuhcdouiyep.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_Cphe2mLKw0igMh6O4Iqang_aR4lArXg';
  var TZ = 'Europe/London';
  var DAYS = 21;

  var form = document.querySelector('form[data-booking]');
  var step = document.getElementById('slot-step');
  if (!form || !step) return;

  var els = {
    range: step.querySelector('[data-range]'),
    prev: step.querySelector('[data-prev]'),
    next: step.querySelector('[data-next]'),
    days: step.querySelector('[data-days]'),
    grid: step.querySelector('[data-grid]'),
    chosen: step.querySelector('[data-chosen]'),
    confirm: step.querySelector('[data-confirm]'),
    back: step.querySelector('[data-back]'),
    none: step.querySelector('[data-none]'),
    status: step.querySelector('.form-status'),
    title: document.querySelector('[data-step-title]')
  };

  var fields = null;      // the details from step 1
  var slots = [];         // Date objects, sorted
  var byDay = {};         // 'YYYY-MM-DD' (UK) -> [Date]
  var dayKeys = [];       // every day in range, UK
  var week = 0;           // which 7 day page
  var selectedDay = null; // for phones
  var chosen = null;      // Date
  var busy = false;

  function parts(d, opts) {
    var out = {};
    new Intl.DateTimeFormat('en-GB', Object.assign({ timeZone: TZ }, opts)).formatToParts(d).forEach(function (p) { out[p.type] = p.value; });
    return out;
  }
  function ukKey(d) {
    var p = parts(d, { year: 'numeric', month: '2-digit', day: '2-digit' });
    return p.year + '-' + p.month + '-' + p.day;
  }
  function time(d) {
    var p = parts(d, { hour: 'numeric', minute: '2-digit', hour12: true });
    return p.hour + ':' + p.minute + (p.dayPeriod || '').toLowerCase().replace(/\s|\./g, '');
  }
  function keyDate(key) { var a = key.split('-'); return new Date(Date.UTC(+a[0], a[1] - 1, +a[2], 12)); }
  function dayName(key, long) { return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: long ? 'long' : 'short' }).format(keyDate(key)); }
  function dayNum(key) { return String(+key.slice(8)); }
  function monthName(key, long) { return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: long ? 'long' : 'short' }).format(keyDate(key)); }
  function longWhen(d) {
    var k = ukKey(d);
    return dayName(k, true) + ' ' + dayNum(k) + ' ' + monthName(k, true) + ', ' + time(d);
  }

  function say(msg, kind) {
    els.status.textContent = msg || '';
    els.status.className = 'form-status' + (kind ? ' is-' + kind : '');
  }

  function rpc(name, body) {
    return fetch(SUPABASE_URL + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (data) {
        if (!r.ok) {
          var e = new Error((data && data.message) || 'Something went wrong.');
          e.code = data && data.code;
          throw e;
        }
        return data;
      });
    });
  }

  function load() {
    els.grid.innerHTML = '<p class="slot-empty">Loading free times…</p>';
    els.days.innerHTML = '';
    return rpc('intro_slots', { p_days: DAYS }).then(function (rows) {
      slots = (rows || []).map(function (r) { return new Date(r.starts_at); });
      byDay = {};
      slots.forEach(function (d) { (byDay[ukKey(d)] = byDay[ukKey(d)] || []).push(d); });
      var today = ukKey(new Date());
      dayKeys = [];
      for (var i = 0; i < DAYS; i++) {
        var d = keyDate(today); d.setUTCDate(d.getUTCDate() + i);
        dayKeys.push(d.toISOString().slice(0, 10));
      }
      // Start on the first week that has a free time.
      var first = slots.length ? dayKeys.indexOf(ukKey(slots[0])) : 0;
      week = Math.max(0, Math.floor(first / 7));
      selectedDay = null;
      render();
    });
  }

  function render() {
    var keys = dayKeys.slice(week * 7, week * 7 + 7);
    var pages = Math.ceil(dayKeys.length / 7);
    els.prev.disabled = week === 0;
    els.next.disabled = week >= pages - 1;
    els.range.textContent = dayName(keys[0]) + ' ' + dayNum(keys[0]) + ' ' + monthName(keys[0]) + ' to ' +
      dayName(keys[keys.length - 1]) + ' ' + dayNum(keys[keys.length - 1]) + ' ' + monthName(keys[keys.length - 1]);
    if (!selectedDay || keys.indexOf(selectedDay) < 0) {
      selectedDay = keys.filter(function (k) { return (byDay[k] || []).length; })[0] || keys[0];
    }

    els.days.innerHTML = '';
    els.grid.innerHTML = '';
    keys.forEach(function (k) {
      var free = byDay[k] || [];
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'slot-day' + (k === selectedDay ? ' is-selected' : '');
      chip.disabled = !free.length;
      chip.setAttribute('aria-pressed', k === selectedDay ? 'true' : 'false');
      chip.innerHTML = '<span class="slot-dow"></span><span class="slot-num"></span>';
      chip.firstChild.textContent = dayName(k);
      chip.lastChild.textContent = dayNum(k);
      chip.addEventListener('click', function () { selectedDay = k; render(); });
      els.days.appendChild(chip);

      var col = document.createElement('div');
      col.className = 'slot-col' + (k === selectedDay ? ' is-selected' : '');
      col.setAttribute('role', 'group');
      col.setAttribute('aria-label', dayName(k, true) + ' ' + dayNum(k) + ' ' + monthName(k, true));
      var head = document.createElement('p');
      head.className = 'slot-head';
      head.innerHTML = '<span></span> <strong></strong>';
      head.firstChild.textContent = dayName(k);
      head.lastChild.textContent = dayNum(k) + ' ' + monthName(k);
      col.appendChild(head);
      if (!free.length) {
        var none = document.createElement('p');
        none.className = 'slot-none';
        none.textContent = 'No times';
        col.appendChild(none);
      }
      free.forEach(function (d) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'slot';
        var on = chosen && chosen.getTime() === d.getTime();
        if (on) b.classList.add('is-chosen');
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.textContent = time(d);
        b.setAttribute('aria-label', longWhen(d));
        b.addEventListener('click', function () { chosen = d; say(''); render(); });
        col.appendChild(b);
      });
      els.grid.appendChild(col);
    });
    if (!slots.length) {
      els.grid.innerHTML = '<p class="slot-empty">There are no free times online right now. Send your details below and we\'ll find a time with you.</p>';
    }

    els.chosen.textContent = chosen ? longWhen(chosen) : 'Pick a time above';
    els.chosen.classList.toggle('is-set', !!chosen);
    els.confirm.disabled = !chosen || busy;
  }

  function sendToInbox(extra) {
    var cfg = window.PMTForms;
    if (!cfg || !cfg.key) return Promise.resolve();
    var data = { access_key: cfg.key, subject: extra.subject, from_name: 'Prime Maths Tutoring website' };
    Object.keys(fields).forEach(function (k) { if (fields[k] !== '') data[k] = fields[k]; });
    Object.keys(extra.add || {}).forEach(function (k) { data[k] = extra.add[k]; });
    return fetch('https://api.web3forms.com/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(data)
    }).then(function (r) { return r.json(); }).then(function (r) { if (!r.success) throw new Error(r.message); });
  }

  function icsDate(d) { return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }

  function showThanks(when, result) {
    var thanks = document.getElementById('thanks');
    var end = new Date(when.getTime() + 30 * 60000);
    var title = 'Free intro call with Prime Maths Tutoring';
    var link = result && result.meet_link;
    var details = (link ? 'Join on Google Meet: ' + link + '\n\n' : 'We\'ll email the Google Meet link before the call.\n\n') +
      'Questions or need to move it? Email hello@primemathstutoring.co.uk';
    setName(thanks);
    thanks.querySelector('[data-when]').textContent = longWhen(when);
    thanks.querySelector('[data-who]').textContent = result && result.tutor ? result.tutor : 'Your tutor';
    var join = thanks.querySelector('[data-join]');
    if (link) { join.href = link; join.hidden = false; } else { join.hidden = true; }
    thanks.querySelector('[data-link-note]').hidden = !!link;
    var g = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(title) +
      '&dates=' + icsDate(when) + '/' + icsDate(end) + '&details=' + encodeURIComponent(details) +
      (link ? '&location=' + encodeURIComponent(link) : '');
    thanks.querySelector('[data-gcal]').href = g;
    var ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Prime Maths Tutoring//Booking//EN', 'BEGIN:VEVENT',
      'UID:' + ((result && result.id) || Date.now()) + '@primemathstutoring.co.uk', 'DTSTAMP:' + icsDate(new Date()),
      'DTSTART:' + icsDate(when), 'DTEND:' + icsDate(end), 'SUMMARY:' + title,
      'DESCRIPTION:' + details.replace(/\n/g, '\\n'), link ? 'LOCATION:' + link : '', 'END:VEVENT', 'END:VCALENDAR']
      .filter(Boolean).join('\r\n');
    var a = thanks.querySelector('[data-ics]');
    a.href = 'data:text/calendar;charset=utf-8,' + encodeURIComponent(ics);
    thanks.querySelector('[data-booked]').hidden = false;
    thanks.querySelector('[data-unbooked]').hidden = true;
    reveal(thanks);
  }

  function showSentNoTime() {
    var thanks = document.getElementById('thanks');
    setName(thanks);
    thanks.querySelector('[data-booked]').hidden = true;
    thanks.querySelector('[data-unbooked]').hidden = false;
    reveal(thanks);
  }

  function setName(thanks) {
    var first = (fields["Student's first name"] || '').split(/\s+/)[0];
    thanks.querySelectorAll('[data-name]').forEach(function (n) { n.textContent = first ? ', ' + first : ''; });
  }

  function reveal(thanks) {
    form.closest('.window').hidden = true;
    thanks.hidden = false;
    thanks.focus({ preventScroll: true });
    thanks.scrollIntoView({ behavior: 'smooth', block: 'center' });
    form.reset();
  }

  // Called by site.js once step 1 is filled in correctly.
  window.PMTBooking = {
    next: function (data) {
      fields = data;
      chosen = null;
      say('');
      form.hidden = true;
      step.hidden = false;
      if (els.title) els.title.textContent = 'Pick a time';
      step.scrollIntoView({ behavior: 'smooth', block: 'start' });
      load().catch(function () {
        els.grid.innerHTML = '<p class="slot-empty">We couldn\'t load the free times. Send your details below and we\'ll find a time with you.</p>';
      });
    }
  };

  els.prev.addEventListener('click', function () { if (week > 0) { week--; selectedDay = null; render(); } });
  els.next.addEventListener('click', function () { week++; selectedDay = null; render(); });
  els.back.addEventListener('click', function () {
    step.hidden = true;
    form.hidden = false;
    if (els.title) els.title.textContent = 'Book a free intro';
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  els.confirm.addEventListener('click', function () {
    if (!chosen || busy) return;
    busy = true;
    render();
    say('Booking…');
    var when = chosen;
    rpc('book_intro', { p: {
      starts_at: when.toISOString(),
      student_name: fields["Student's first name"] || '',
      parent_name: fields['Parent or guardian'] || '',
      email: fields.email || '',
      phone: fields.Phone || '',
      year_group: fields['Year group'] || '',
      subject: fields.Subject || '',
      exam_board: fields['Exam board'] || '',
      grades: fields['Current and target grade'] || '',
      notes: fields['Anything else'] || ''
    } }).then(function (result) {
      // A copy to the inbox as well, so nothing is missed while email notifications are being set up.
      sendToInbox({ subject: 'Intro booked: ' + longWhen(when), add: { 'Booked time': longWhen(when) + ' (UK time)' } }).catch(function () {});
      busy = false;
      showThanks(when, result);
    }).catch(function (err) {
      busy = false;
      var taken = err.code === 'P0002';
      say(err.message || 'Sorry, that didn\'t work. Please try again.', 'error');
      if (taken) { chosen = null; load().catch(function () {}); } else render();
    });
  });

  els.none.addEventListener('click', function () {
    if (busy) return;
    busy = true;
    say('Sending…');
    sendToInbox({ subject: 'New booking (no time picked): free intro session', add: { 'Booked time': 'None of the times worked. Please get in touch.' } })
      .then(function () { busy = false; showSentNoTime(); })
      .catch(function () { busy = false; say('Sorry, that didn\'t send. Please try again, or email hello@primemathstutoring.co.uk.', 'error'); });
  });
})();
