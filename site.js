// Prime Maths Tutoring: shared script for every page except the student area.
(function () {
  var year = document.getElementById('year');
  if (year) year.textContent = new Date().getFullYear();

  // How long until each exam, in weeks. An exam that has passed is hidden, and so is the whole strip once they all have.
  document.querySelectorAll('[data-countdown]').forEach(function (strip) {
    var today = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date())), first = null;
    strip.querySelectorAll('[data-exam]').forEach(function (li) {
      var days = Math.round((new Date(li.dataset.exam) - today) / 864e5), weeks = Math.floor(days / 7);
      if (days < 0) { li.hidden = true; return; }
      if (first === null || weeks < first) first = weeks;
      if (days) li.querySelector('span').prepend('until ');
      li.querySelector('strong').textContent = days === 0 ? 'Today' : weeks >= 2 ? weeks + ' weeks' : days + (days === 1 ? ' day' : ' days');
    });
    strip.hidden = first === null;
    var note = strip.querySelector('p');
    if (note && first >= 2) note.querySelector('[data-lessons]').textContent = 'about ' + first + ' lessons';
    else if (note) note.hidden = true;
  });

  // The next free intro call, from the real calendar. Pressing it opens the booking page with that time picked.
  // If it can't be fetched, the link stays as it is and still goes to the booking page.
  (function () {
    var link = document.querySelector('[data-next-free] a');
    if (!link || !window.fetch) return;
    var key = 'sb_publishable_Cphe2mLKw0igMh6O4Iqang_aR4lArXg';
    fetch('https://ebakrrsdpwuhcdouiyep.supabase.co/rest/v1/rpc/intro_slots', {
      method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: '{"p_days":21}'
    }).then(function (r) { return r.ok ? r.json() : []; }).then(function (rows) {
      if (!rows || !rows.length) return;
      var at = new Date(rows[0].starts_at), uk = function (d, o) { return new Intl.DateTimeFormat('en-GB', Object.assign({ timeZone: 'Europe/London' }, o)).format(d); };
      var day = { year: 'numeric', month: 'numeric', day: 'numeric' };
      var when = uk(at, day) === uk(new Date(), day) ? 'today' : uk(at, day) === uk(new Date(Date.now() + 864e5), day) ? 'tomorrow' : uk(at, { weekday: 'long', day: 'numeric', month: 'long' });
      link.textContent = 'Next free call: ' + when + ', ' + uk(at, { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s/g, '').toLowerCase();
      link.href += (link.href.indexOf('?') < 0 ? '?' : '&') + 'at=' + at.getTime();
      link.parentNode.classList.add('is-live');
    }).catch(function () { /* the plain link still works */ });
  })();

  // The marked exam question: buttons to change question, and to switch between a common answer and full marks.
  // Without this script, every question and both answers are simply shown one after the other.
  (function () {
    var box = document.getElementById('marks');
    if (!box) return;
    function press(group, button) {
      group.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(b === button)); });
    }
    var sheets = box.querySelectorAll('[data-sheet]'), pick = box.querySelector('.marked-pick');
    function show(name) { sheets.forEach(function (s) { s.hidden = s.dataset.sheet !== name; }); }
    box.classList.add('is-ready');
    pick.hidden = false;
    show(sheets[0].dataset.sheet);
    pick.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (b) { press(pick, b); show(b.dataset.q); }
    });
    sheets.forEach(function (sheet) {
      var choose = sheet.querySelector('.sheet-pick'), answers = sheet.querySelectorAll('[data-answer]');
      function answer(n) { answers.forEach(function (a) { a.hidden = a.dataset.answer !== n; }); }
      choose.hidden = false;
      answer('0');
      choose.addEventListener('click', function (e) {
        var b = e.target.closest('button');
        if (b) { press(choose, b); answer(b.dataset.a); }
      });
    });
  })();

  // Feedback carousel: moves on every 5 seconds, and pauses while someone is reading or using it.
  (function () {
    var section = document.getElementById('reviews');
    if (!section || section.hidden) return;
    var track = section.querySelector('.reviews-track');
    var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var behavior = still ? 'auto' : 'smooth';
    var paused = false;

    function step(dir) {
      var card = track.querySelector('.review');
      var gap = parseFloat(getComputedStyle(track).columnGap) || 0;
      var width = card ? card.getBoundingClientRect().width + gap : track.clientWidth;
      var atEnd = track.scrollLeft + track.clientWidth >= track.scrollWidth - 4;
      var atStart = track.scrollLeft <= 4;
      if (dir > 0 && atEnd) track.scrollTo({ left: 0, behavior: behavior });
      else if (dir < 0 && atStart) track.scrollTo({ left: track.scrollWidth, behavior: behavior });
      else track.scrollBy({ left: dir * width, behavior: behavior });
    }

    section.querySelectorAll('.round-btn').forEach(function (b) {
      b.addEventListener('click', function () { step(Number(b.dataset.dir)); });
    });
    ['mouseenter', 'focusin', 'touchstart'].forEach(function (e) {
      section.addEventListener(e, function () { paused = true; }, { passive: true });
    });
    ['mouseleave', 'focusout'].forEach(function (e) {
      section.addEventListener(e, function () { paused = false; });
    });
    if (!still) setInterval(function () { if (!paused && !document.hidden) step(1); }, 5000);
  })();

  // Phones: show the booking bar once the top of the page has gone, and hide it again
  // near the closing "Ready to get started?" box (which has its own button) and the footer.
  (function () {
    var bar = document.getElementById('cta-bar');
    if (!bar || !('IntersectionObserver' in window)) return;
    var hero = document.querySelector('.hero .actions');
    var ends = document.querySelectorAll('.closing, .site-footer');
    var heroGone = false, endInView = false;
    function update() {
      var show = heroGone && !endInView;
      bar.classList.toggle('is-shown', show);
      bar.hidden = !show;
    }
    new IntersectionObserver(function (entries) {
      heroGone = !entries[0].isIntersecting && entries[0].boundingClientRect.top < 0;
      update();
    }).observe(hero);
    var seen = new Set();
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) seen.add(e.target); else seen.delete(e.target); });
      endInView = seen.size > 0;
      update();
    });
    ends.forEach(function (el) { io.observe(el); });
  })();

  // Forms: both send to your email through Web3Forms. Paste your access key here (see README).
  var WEB3FORMS_KEY = '980257b5-da28-4e19-800e-0b23003da30c';
  var CONTACT_EMAIL = 'hello@primemathstutoring.co.uk';
  window.PMTForms = { key: WEB3FORMS_KEY, email: CONTACT_EMAIL };

  document.querySelectorAll('form.form').forEach(function (form) {
    var status = form.querySelector('.form-status');
    var button = form.querySelector('button[type="submit"]');

    function say(message, kind) {
      status.textContent = message;
      status.className = 'form-status' + (kind ? ' is-' + kind : '');
    }

    function clear(e) {
      var el = e.target;
      if (el.type === 'radio') form.querySelectorAll('input[name="' + el.name + '"]').forEach(function (r) { r.removeAttribute('aria-invalid'); });
      else el.removeAttribute('aria-invalid');
    }
    form.addEventListener('input', clear);
    form.addEventListener('change', clear);

    // A link like /contact?topic=prices picks the matching topic, then tidies the address.
    // A link like /book?subject=GCSE%20Maths (from the level pages) chooses that subject.
    var subject = new URLSearchParams(location.search).get('subject');
    var subjectBox = form.querySelector('select[name="Subject"]');
    if (subject && subjectBox) {
      Array.prototype.forEach.call(subjectBox.options, function (o) { if (o.text === subject) subjectBox.value = o.value || o.text; });
    }

    var wanted = new URLSearchParams(location.search).get('topic') || location.hash.slice(1);
    var topic = wanted && form.querySelector('[data-topic="' + wanted + '"]');
    if (topic) {
      topic.checked = true;
      try { history.replaceState(null, '', location.pathname); } catch (err) {}
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var firstProblem = null;
      Array.prototype.forEach.call(form.elements, function (el) {
        if (!el.willValidate) return;
        if (el.checkValidity()) el.removeAttribute('aria-invalid');
        else { el.setAttribute('aria-invalid', 'true'); firstProblem = firstProblem || el; }
      });
      if (firstProblem) {
        say('Please fill in or check the highlighted boxes.', 'error');
        firstProblem.focus();
        return;
      }
      if (form.elements.botcheck.checked) return;
      // The booking page moves on to picking a time (booking.js) instead of sending straight away.
      if (form.hasAttribute('data-booking') && window.PMTBooking) {
        var details = {};
        new FormData(form).forEach(function (value, key) {
          if (key === 'botcheck') return;
          details[key] = details[key] ? details[key] + ', ' + value : String(value).trim();
        });
        say('');
        window.PMTBooking.next(details);
        return;
      }
      if (WEB3FORMS_KEY.indexOf('PASTE') === 0) {
        say('This form isn\'t connected to an inbox yet. Please email ' + CONTACT_EMAIL + ' instead.', 'error');
        return;
      }

      var data = { access_key: WEB3FORMS_KEY, subject: form.dataset.subject, from_name: 'Prime Maths Tutoring website' };
      new FormData(form).forEach(function (value, key) {
        if (key === 'botcheck' || value === '') return;
        data[key] = data[key] ? data[key] + ', ' + value : value;
      });

      button.disabled = true;
      say('Sending…');
      fetch('https://api.web3forms.com/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(data)
      })
        .then(function (response) { return response.json(); })
        .then(function (result) {
          if (!result.success) throw new Error(result.message);
          // The booking page swaps the form for a thank-you message; other forms just say thanks.
          var thanks = form.dataset.thanks && document.getElementById(form.dataset.thanks);
          if (thanks) {
            var name = thanks.querySelector('[data-name]');
            var nameField = form.querySelector('[data-name-field]');
            if (name && nameField && nameField.value.trim()) name.textContent = ', ' + nameField.value.trim().split(/\s+/)[0];
            form.closest('.window').hidden = true;
            thanks.hidden = false;
            thanks.focus({ preventScroll: true });
            thanks.scrollIntoView({ behavior: 'smooth', block: 'center' });
          } else {
            say('Thanks, that\'s been sent. We\'ll be in touch within 24 hours.', 'success');
          }
          form.reset();
        })
        .catch(function () {
          say('Sorry, that didn\'t send. Please try again, or email ' + CONTACT_EMAIL + '.', 'error');
        })
        .then(function () { button.disabled = false; });
    });
  });

  // Sections of the home page have their own clean addresses (/feedback, /prices and so on).
  // Pressing a tab lines its heading up just under the top bar, highlights it straight away and shows its address.
  // While scrolling normally, the tab for the section on screen stays highlighted.
  (function () {
    var nav = document.querySelector('.tabs');
    if (!nav) return;
    var header = document.querySelector('.site-header');
    var tabs = Array.prototype.slice.call(nav.querySelectorAll('a[data-section]'));
    // On the other pages the section tabs are plain links back to the home page.
    if (!tabs.length || !document.getElementById('top')) return;
    var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var GAP = 24;
    // After a tab is pressed, hold its highlight until the page arrives (or the visitor scrolls themselves).
    var lock = null;

    // Address for each section, taken from the tabs: { reviews: '/feedback', ... }
    var pathFor = {};
    var sectionFor = { 'at-a-glance': 'top', 'our-logo': 'logo' };   // the logo is part of About, so it has no tab
    tabs.forEach(function (a) {
      var path = a.getAttribute('href');
      pathFor[a.dataset.section] = path;
      sectionFor[path.replace(/^\/+|\/+$/g, '')] = a.dataset.section;
    });

    function target(id) {
      var section = document.getElementById(id);
      if (!section) return null;
      return section.querySelector('.section-head') || section;
    }

    function highlight(id) {
      if (id === 'logo') id = 'about';
      var active = null;
      tabs.forEach(function (a) {
        if (a.dataset.section === id) { a.setAttribute('aria-current', 'true'); active = a; }
        else a.removeAttribute('aria-current');
      });
      // On phones the tabs scroll sideways, so keep the highlighted one in view.
      if (active && nav.scrollWidth > nav.clientWidth) {
        nav.scrollTo({ left: active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2, behavior: still ? 'auto' : 'smooth' });
      }
    }

    function go(id, smooth) {
      var el = target(id);
      if (!el) return;
      var top = id === 'top' ? 0 : el.getBoundingClientRect().top + window.scrollY - header.offsetHeight - GAP;
      top = Math.min(Math.max(0, top), document.documentElement.scrollHeight - window.innerHeight);
      highlight(id);
      lock = { top: top, until: Date.now() + 2000 };
      window.scrollTo({ top: top, behavior: smooth && !still ? 'smooth' : 'auto' });
    }

    function setAddress(id, replace) {
      var path = pathFor[id] || '/';
      if (location.pathname === path && !location.search && !location.hash) return;
      try { history[replace ? 'replaceState' : 'pushState']({ section: id }, '', path); } catch (err) {}
    }

    document.querySelectorAll('a[data-section]').forEach(function (a) {
      a.addEventListener('click', function (e) {
        if (!target(a.dataset.section)) return;
        e.preventDefault();
        go(a.dataset.section, true);
        setAddress(a.dataset.section, false);
      });
    });

    // Back and forward buttons move between sections.
    window.addEventListener('popstate', function () {
      go(sectionFor[location.pathname.replace(/^\/+|\/+$/g, '')] || 'top', true);
    });

    // Arriving at a section's address. /feedback and the like are small pages (feedback.html) that send people here,
    // handing the section over; older links with #reviews and so on still work too.
    window.addEventListener('load', function () {
      var slug = null;
      try { slug = sessionStorage.getItem('pmt-section'); sessionStorage.removeItem('pmt-section'); } catch (err) {}
      slug = slug || new URLSearchParams(location.search).get('section');
      var id = slug ? sectionFor[slug] : (location.hash && document.getElementById(location.hash.slice(1)) && pathFor[location.hash.slice(1)] ? location.hash.slice(1) : null);
      if (id) {
        go(id, false);
        setAddress(id, true);
      }
    });

    function update() {
      if (lock) {
        if (Math.abs(window.scrollY - lock.top) > 2 && Date.now() < lock.until) return;
        lock = null;
        return;
      }
      var line = header.offsetHeight + window.innerHeight * 0.3;
      var current = tabs[0].dataset.section;
      tabs.forEach(function (a) {
        var el = target(a.dataset.section);
        if (el && el.getBoundingClientRect().top <= line) current = a.dataset.section;
      });
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) current = tabs[tabs.length - 1].dataset.section;
      if (window.scrollY < 10) current = tabs[0].dataset.section;
      if (!nav.querySelector('[data-section="' + current + '"][aria-current]')) highlight(current);
    }

    var ticking = false;
    window.addEventListener('scroll', function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () { ticking = false; update(); });
    }, { passive: true });
    ['wheel', 'touchstart', 'keydown'].forEach(function (type) {
      window.addEventListener(type, function () { lock = null; }, { passive: true });
    });
    update();
  })();
})();
