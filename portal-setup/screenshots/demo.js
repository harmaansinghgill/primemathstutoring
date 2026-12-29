// Stands in for the database while the screenshots are taken. Everyone here is made up, apart from the tutor's name.
// Loaded in place of vendor/supabase.js by take.js, never by the website itself.
(function () {
  var at = function (d, t) { return new Date('2027-01-' + d + 'T' + t + ':00Z').toISOString(); };
  var T = {
    profiles: [{ id: 's', email: 'sam@example.com', full_name: 'Sam Taylor', role: 'student', tutor_id: 't', also_tutors: [], subjects: ['maths'], hourly_rate_pence: 2500, created_at: at('04', '10:00') }],
    lessons: [{ id: 'l', student_id: 's', tutor_id: 't', subject: 'Maths', weekday: 1, start_time: '17:30:00', minutes: 60, starts_on: '2026-11-02', status: 'active', meet_link: 'https://meet.google.com/' }],
    homework: [
      { id: 'h2', title: 'Trigonometry in right-angled triangles', subject: 'maths', due_date: '2027-01-16', instructions: 'Do Section A first. Leave anything that takes more than ten minutes and we\'ll look at it on Monday.', attachment_path: 'x', attachment_name: 'Trigonometry homework.pdf', created_at: at('11', '18:40') },
      { id: 'h1', title: 'Quadratic graphs and turning points', subject: 'maths', due_date: '2027-01-10', instructions: '', attachment_path: 'x', attachment_name: 'Quadratic graphs homework.pdf', created_at: at('04', '18:40') },
    ],
    homework_students: [{ homework_id: 'h1', student_id: 's' }, { homework_id: 'h2', student_id: 's' }],
    submissions: [{ id: 'x1', homework_id: 'h1', student_id: 's', submitted_at: at('09', '15:10'), marked_at: at('10', '11:20'), mark: '38/45',
      feedback: 'Really good work, Sam. Your turning points were all right, and you explained how you got them.\n\nQuestion 6: you halved the 8 but forgot to square it. Have another go at that one and we\'ll check it together on Monday.',
      files: [{ path: 'a', name: 'Page 1.jpg' }, { path: 'b', name: 'Page 2.jpg' }], note: '' }],
    messages: [
      { id: 'm1', student_id: 's', sender_id: 's', homework_id: null, body: 'Hi, I\'m stuck on question 4. How do I know if it\'s sin or cos?', files: [], created_at: at('13', '17:05') },
      { id: 'm2', student_id: 's', sender_id: 't', homework_id: null, body: 'Good question. Label the sides first: opposite, adjacent and hypotenuse. Then see which two the question is about. If it\'s adjacent and hypotenuse, it\'s cos.', files: [], created_at: at('13', '17:21') },
      { id: 'm3', student_id: 's', sender_id: 's', homework_id: null, body: 'Got it, thank you! It was cos. I got 7.4 cm', files: [], created_at: at('13', '17:34') },
      { id: 'm4', student_id: 's', sender_id: 't', homework_id: null, body: 'Spot on. See you Monday!', files: [], created_at: at('13', '17:36') },
    ],
    thread_reads: [{ user_id: 's', student_id: 's', last_read_at: at('14', '08:00') }],
    notifications: [
      { id: 'n1', user_id: 's', kind: 'due_1', title: 'Due tomorrow: Trigonometry in right-angled triangles', body: 'Due Sat 16 Jan. You haven\'t handed it in yet.', created_at: at('15', '16:05'), read_at: null },
      { id: 'n2', user_id: 's', kind: 'message', title: 'New message from Harmaan', body: 'Spot on. See you Monday!', created_at: at('13', '17:36'), read_at: at('13', '18:00') },
      { id: 'n3', user_id: 's', kind: 'homework_set', title: 'New homework: Trigonometry in right-angled triangles', body: 'Due Sat 16 Jan', created_at: at('11', '18:40'), read_at: at('11', '19:00') },
      { id: 'n4', user_id: 's', kind: 'marked', title: 'Marked: Quadratic graphs and turning points', body: 'Your mark: 38/45. Your tutor left feedback', created_at: at('10', '11:20'), read_at: at('10', '12:00') },
    ],
    billing_accounts: [{ student_id: 's', status: 'active', method_type: 'bacs_debit', method_label: 'Direct Debit, account ending 2345', set_up_at: at('02', '12:00') }],
    lesson_sessions: [['11', 'processing'], ['04', 'paid']].map(function (x) {
      return { id: 'q' + x[0], lesson_id: 'l', student_id: 's', tutor_id: 't', subject: 'Maths', starts_at: at(x[0], '17:30'), minutes: 60, status: 'happened', charge_status: x[1], amount_pence: 2500, cancelled_at: null };
    }),
    business_settings: [{ late_cancel_percent: 100 }],
    resources: [],
  };
  // For the science website (take.js science): the same week, but physics
  if (/for=science/.test(location.search)) {
    var swap = [['"maths"', '"physics"'], ['"subject":"Maths"', '"subject":"GCSE Physics"'],
      ['Trigonometry in right-angled triangles', 'Speed, acceleration and braking'], ['Trigonometry homework.pdf', 'Speed and acceleration homework.pdf'],
      ['Quadratic graphs and turning points', 'Resistance and I-V graphs'], ['Quadratic graphs homework.pdf', 'Resistance homework.pdf'],
      ['Your turning points were all right, and you explained how you got them.', 'Your I-V graphs were all right, and you explained why the lamp\'s one curves.'],
      ['you halved the 8 but forgot to square it. Have another go at that one', 'the current was in milliamps, so change it to amps before you use V = IR. Have another go at that one'],
      ['How do I know if it\'s sin or cos?', 'How do I know which equation to use?'],
      ['Label the sides first: opposite, adjacent and hypotenuse. Then see which two the question is about. If it\'s adjacent and hypotenuse, it\'s cos.', 'Write down what you\'re given and what you want. If you\'re given a distance but no time, it\'s v² - u² = 2as.'],
      ['It was cos. I got 7.4 cm', 'I got 12 m/s'], ['from Harmaan', 'from Alex']];
    var text = JSON.stringify(T);
    swap.forEach(function (x) { text = text.split(x[0]).join(x[1]); });
    T = JSON.parse(text);
  }
  var TUTOR = /for=science/.test(location.search) ? 'Alex' : 'Harmaan';
  function query(t) {
    var one = false, q = {};
    ['select', 'order', 'limit', 'range', 'eq', 'gte', 'lte', 'in', 'is', 'or', 'neq', 'update', 'insert', 'upsert', 'delete'].forEach(function (k) { q[k] = function () { return q; }; });
    q.single = q.maybeSingle = function () { one = true; return q; };
    q.then = function (a, b) { var rows = JSON.parse(JSON.stringify(T[t] || [])); return Promise.resolve({ data: one ? rows[0] : rows, error: null }).then(a, b); };
    return q;
  }
  var chan = { on: function () { return chan; }, subscribe: function () { return chan; } };
  window.supabase = { createClient: function () { return {
    from: query,
    rpc: function (n) { return Promise.resolve({ data: n === 'staff_names' ? [{ id: 't', full_name: TUTOR }] : null, error: null }); },
    auth: { onAuthStateChange: function () {}, getSession: function () { return Promise.resolve({ data: { session: {} } }); }, getUser: function () { return Promise.resolve({ data: { user: { id: 's' } } }); }, signOut: function () {} },
    functions: { invoke: function () { return Promise.resolve({ data: { mode: 'live' }, error: null }); } },
    storage: { from: function () { return { createSignedUrl: function () { return Promise.resolve({ data: { signedUrl: '#' } }); } }; } },
    channel: function () { return chan; }, removeChannel: function () {},
  }; } };
})();
