// Past papers and exam dates for the Past papers tab in the student area.
//
// Only papers the boards have made public are here. Newer ones (June 2026) are still locked for schools: when a board
// releases them, add the series to the end of its list below, like 'jun26'.
// Exam dates come from each board's own final timetable, checked on 24 December 2026:
//   AQA      aqa.org.uk, Exams administration, Dates and timetables
//   Edexcel  qualifications.pearson.com, Support, Exam timetables
//   OCR      ocr.org.uk, Administration, Key dates and timetables
// Leave a sitting out until the board has published its final dates: the page then says they aren't out yet.
window.PAPERS = (function () {
  var NAMES = { jun: 'June', nov: 'November', oct: 'October' };
  var EXTRA = { sample: 'Sample papers', specimen: 'Specimen papers', specimen1: 'Specimen set 1', specimen2: 'Specimen set 2', practice: 'Practice papers' };
  // 'jun25' is June 2025
  function seriesName(id) { return EXTRA[id] || NAMES[id.slice(0, 3)] + ' 20' + id.slice(3); }

  // Oldest first, as that's the order to do them in
  var GCSE = 'jun17 nov17 jun18 nov18 jun19 nov19 nov20 nov21 jun22 nov22 jun23 nov23 jun24 nov24 jun25';
  var GCSE_DATES = {
    '2027-06': ['2027-05-14 am', '2027-05-27 am', '2027-06-14 am'],
    '2027-11': ['2027-11-03 am', '2027-11-05 am', '2027-11-09 am'],
  };
  var A_LEVEL = 'jun18 jun19 nov20 nov21 jun22 jun23 jun24 jun25';
  var A_DATES = { '2027-06': ['2027-05-26 pm', '2027-06-09 pm', '2027-06-16 pm'] };
  var AS_DATES = { '2027-06': ['2027-05-13 pm', '2027-05-21 pm'] };

  // Each paper: id, short name, what's in it, marks, and which exam it's part of (1, 2 or 3)
  function p(id, name, about, marks, exam) { return { id: id, name: name, about: about, marks: marks, exam: exam || +id }; }
  function threeBy(marks, no, first) { return [0, 1, 2].map(function (i) { return p(String(first + i), 'Paper ' + (first + i), i === no ? 'no calculator' : 'calculator', marks, i + 1); }); }

  var AQA = 'https://www.aqa.org.uk/subjects/mathematics/', PEARSON = 'https://qualifications.pearson.com/en/support/support-topics/exams/past-papers.html',
    OCR = 'https://www.ocr.org.uk/qualifications/', OCR_A = OCR + 'as-and-a-level/mathematics-a-h230-h240-from-2017/assessment/', OCR_B = OCR + 'as-and-a-level/mathematics-b-mei-h630-h640-from-2017/assessment/';

  var courses = [
    { id: 'gcse-aqa-higher', group: 'GCSE Maths', name: 'GCSE Maths Higher', board: 'AQA', papers: threeBy(80, 0, 1), series: 'specimen ' + GCSE + ' nov25', dates: GCSE_DATES, link: AQA + 'gcse/mathematics-8300/assessment-resources' },
    { id: 'gcse-aqa-foundation', group: 'GCSE Maths', name: 'GCSE Maths Foundation', board: 'AQA', papers: threeBy(80, 0, 1), series: 'specimen ' + GCSE + ' nov25', dates: GCSE_DATES, link: AQA + 'gcse/mathematics-8300/assessment-resources' },
    { id: 'gcse-edexcel-higher', group: 'GCSE Maths', name: 'GCSE Maths Higher', board: 'Edexcel', papers: threeBy(80, 0, 1), series: 'sample specimen1 specimen2 ' + GCSE, dates: GCSE_DATES, link: PEARSON },
    { id: 'gcse-edexcel-foundation', group: 'GCSE Maths', name: 'GCSE Maths Foundation', board: 'Edexcel', papers: threeBy(80, 0, 1), series: 'sample specimen1 specimen2 ' + GCSE, dates: GCSE_DATES, link: PEARSON },
    { id: 'gcse-ocr-higher', group: 'GCSE Maths', name: 'GCSE Maths Higher', board: 'OCR', papers: threeBy(100, 1, 4), series: 'sample practice ' + GCSE, dates: GCSE_DATES, link: OCR + 'gcse/mathematics-j560-from-2015/assessment/' },
    { id: 'gcse-ocr-foundation', group: 'GCSE Maths', name: 'GCSE Maths Foundation', board: 'OCR', papers: threeBy(100, 1, 1), series: 'sample practice ' + GCSE, dates: GCSE_DATES, link: OCR + 'gcse/mathematics-j560-from-2015/assessment/' },

    { id: 'a-level-edexcel', group: 'A level Maths', name: 'A level Maths', board: 'Edexcel', papers: [p('1', 'Paper 1', 'pure', 100), p('2', 'Paper 2', 'pure', 100), p('3s', 'Paper 3 Stats', 'statistics', 50, 3), p('3m', 'Paper 3 Mech', 'mechanics', 50, 3)],
      exams: ['Paper 1', 'Paper 2', 'Paper 3'], series: 'sample specimen ' + A_LEVEL.replace('nov20', 'oct20').replace('nov21', 'oct21'), dates: A_DATES, link: PEARSON },
    { id: 'a-level-aqa', group: 'A level Maths', name: 'A level Maths', board: 'AQA', papers: [p('1', 'Paper 1', 'pure', 100), p('2', 'Paper 2', 'pure and mechanics', 100), p('3', 'Paper 3', 'pure and statistics', 100)], series: 'specimen ' + A_LEVEL, dates: A_DATES, link: AQA + 'a-level/mathematics-7357/assessment-resources' },
    { id: 'a-level-ocr-a', group: 'A level Maths', name: 'A level Maths', board: 'OCR A', papers: [p('1', 'Paper 1', 'pure', 100), p('2', 'Paper 2', 'pure and statistics', 100), p('3', 'Paper 3', 'pure and mechanics', 100)], series: 'sample ' + A_LEVEL, dates: A_DATES, link: OCR_A },
    { id: 'a-level-ocr-mei', group: 'A level Maths', name: 'A level Maths', board: 'OCR MEI', papers: [p('1', 'Paper 1', 'pure and mechanics', 100), p('2', 'Paper 2', 'pure and statistics', 100), p('3', 'Paper 3', 'pure and comprehension', 75)], series: 'sample ' + A_LEVEL, dates: A_DATES, link: OCR_B },

    { id: 'as-edexcel', group: 'AS Maths', name: 'AS Maths', board: 'Edexcel', papers: [p('1', 'Paper 1', 'pure', 100), p('2s', 'Paper 2 Stats', 'statistics', 30, 2), p('2m', 'Paper 2 Mech', 'mechanics', 30, 2)], exams: ['Paper 1', 'Paper 2'], series: 'sample specimen ' + A_LEVEL.replace('nov20', 'oct20'), dates: AS_DATES, link: PEARSON },
    { id: 'as-aqa', group: 'AS Maths', name: 'AS Maths', board: 'AQA', papers: [p('1', 'Paper 1', 'pure and mechanics', 80), p('2', 'Paper 2', 'pure and statistics', 80)], series: 'specimen ' + A_LEVEL, dates: AS_DATES, link: AQA + 'as-level/mathematics-7356/assessment-resources' },
    { id: 'as-ocr-a', group: 'AS Maths', name: 'AS Maths', board: 'OCR A', papers: [p('1', 'Paper 1', 'pure and statistics', 75), p('2', 'Paper 2', 'pure and mechanics', 75)], series: 'sample ' + A_LEVEL, dates: AS_DATES, link: OCR_A },
    { id: 'as-ocr-mei', group: 'AS Maths', name: 'AS Maths', board: 'OCR MEI', papers: [p('1', 'Paper 1', 'pure and mechanics', 70), p('2', 'Paper 2', 'pure and statistics', 70)], series: 'sample ' + A_LEVEL, dates: AS_DATES, link: OCR_B },
  ];
  courses.forEach(function (c) {
    c.series = c.series.split(' ').map(function (id) { return { id: id, name: seriesName(id) }; });
    c.exams = c.exams || c.papers.map(function (x) { return x.name; });
  });
  return { courses: courses };
})();
