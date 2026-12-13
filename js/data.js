/* =========================================================================
   CampusPulse — data.js
   Sample notices used by the "Try Demo" flow and the sample chips.
   Dates are generated relative to today so the demo never shows a stale
   deadline. Text is intentionally messy, the way real notices are.
   ========================================================================= */
(function (root) {
  'use strict';

  var U = root.CPUtils;

  function inDays(offset) {
    var d = new Date();
    d.setDate(d.getDate() + offset);
    return U.toISODate(d);
  }

  function pretty(offset) {
    return U.formatDate(inDays(offset), 'long');
  }

  function buildSamples() {
    return [
      {
        id: 'exam-internship',
        label: 'Exam + internship',
        tag: 'Department notice',
        title: 'Mid-semester exam and winter internship',
        text: [
          'Dear Students,',
          'This is to inform all students of CSE 3rd semester that the mid-semester examination for Data Structures will be held on ' + pretty(9) + ' at 10:00 AM in Block C, Room 204.',
          'Hall tickets must be collected from the department office on or before ' + pretty(5) + '. Students with pending fee dues will not be issued a hall ticket.',
          'The winter internship programme at Infosys is open for pre-final year students with a CGPA of 7.0 or above. The stipend is Rs. 25,000 per month and the internship is fully remote. Applications close on ' + pretty(14) + '. Apply at https://careers.example.com/winter-intern',
          'Attendance is compulsory for all lab sessions. Please carry your college ID card to every exam.'
        ].join('\n\n')
      },
      {
        id: 'scholarship',
        label: 'Scholarship',
        tag: 'Scholarship cell',
        title: 'National Merit Scholarship 2026',
        text: [
          'Dear Students,',
          'The National Merit Scholarship is now open for students with a family income below Rs. 2,50,000 per annum. Eligible candidates must submit the income certificate and the last two mark sheets to the scholarship cell by ' + pretty(11) + '.',
          'The application form is available at www.scholarships.example.org/apply. Incomplete applications will be rejected without notice.',
          'For queries, contact the scholarship cell at Room 12, Administrative Block.'
        ].join('\n\n')
      },
      {
        id: 'placement',
        label: 'Placement drive',
        tag: 'Placement cell',
        title: 'Campus placement drive — TCS',
        text: [
          'TCS is conducting a campus placement drive for final year B.Tech students on ' + pretty(7) + '. Eligible branches are CSE, IT and ECE with a minimum of 60% aggregate and no active backlogs.',
          'The role is for the position of Assistant System Engineer with a package of 7 LPA. Registration closes on ' + pretty(3) + ' at 11:59 PM.',
          'Students must register on the placement portal and upload their updated resume before the deadline. Shortlisted candidates will attend a technical interview on ' + pretty(12) + '.'
        ].join('\n\n')
      },
      {
        id: 'hackathon',
        label: 'Hackathon',
        tag: 'Student society',
        title: 'TechFest 36-hour hackathon',
        text: [
          'TechFest 2026 — 36-hour Hackathon',
          'The Computer Science Society is organising a 36-hour hackathon on ' + pretty(18) + ' in the Main Auditorium. Teams of up to four students can participate.',
          'Themes include healthcare, sustainability and campus life. A prize pool of Rs. 50,000 will be awarded to the top three teams. Registration is free and closes on ' + pretty(10) + '.',
          'Register your team at https://techfest.example.edu/hackathon. Bring your own laptop and extension cord.'
        ].join('\n\n')
      }
    ];
  }

  root.CPSamples = {
    all: buildSamples(),
    byId: function (id) {
      var list = buildSamples();
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === id) return list[i];
      }
      return null;
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
