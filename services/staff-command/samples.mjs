// Invented examples only. This repository is public: never put a real name, number, reading, location or briefing here.
export const samples = {
  sample: true,
  sections: [
    {
      title: 'Staff contacts',
      columns: ['Role', 'Name', 'Phone'],
      rows: [
        ['Duty officer', 'Sample Person A', '559-555-0101'],
        ['Road crew lead', 'Sample Person B', '559-555-0102'],
        ['Pump operator', 'Sample Person C', '559-555-0103'],
      ],
    },
    {
      title: 'Drainage and pumps',
      columns: ['Pump', 'Status', 'Last checked'],
      rows: [
        ['Sample Pump 1', 'Ready', '7:10 AM'],
        ['Sample Pump 2', 'Needs fuel', '6:45 AM'],
        ['Sample Pump 3', 'Not confirmed', 'None'],
      ],
    },
    {
      title: 'Private creek sensor',
      columns: ['Sensor', 'Level', 'Trend'],
      rows: [['Sample Creek at Sample Road', '2.4 ft', 'Rising']],
    },
    {
      title: 'Partner briefing',
      text: 'Sample briefing. Invented text that shows where a partner-only briefing would appear.',
    },
  ],
};
