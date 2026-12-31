// Invented examples only. This repository is public: never put a real name, number, reading, location or briefing here.
// The map spots are open places picked for the demo. No County pump or sensor is there.
export const samples = {
  sample: true,
  contacts: [
    ['Sample Creek, west side', 'Sample Person A, Roads', '559-555-0101'],
    ['Sample River levee', 'Sample Person B, levee district', '559-555-0102'],
    ['Sample Pumps 1 to 3', 'Sample Person C, pump crew', '559-555-0103'],
    ['After hours', 'Sample duty officer', '559-555-0104'],
  ],
  pumps: [
    { name: 'Sample Pump 1', status: 'Ready', checked: '7:10 AM', at: [-120.3, 36.61] },
    { name: 'Sample Pump 2', status: 'Needs fuel', checked: '6:45 AM', at: [-119.95, 36.6] },
    { name: 'Sample Pump 3', status: 'Not checked', checked: 'Not today', at: [-119.6, 36.6] },
  ],
  sensors: [{ name: 'Sample Creek sensor', status: 'Rising', reading: '2.4 ft, up 0.6 ft in 3 hours', at: [-120.28, 36.4] }],
  road: {
    name: 'Sample Highway at Sample Bridge',
    status: 'Open, being watched',
    checked: '9:05 AM by Sample Person D, highway crew',
    plan: [
      ['Being watched for', 'Mud and water on the road'],
      ['Who is watching', 'Sample night crew, on site until 6:00 AM'],
      ['If it closes', 'Sample Road is the way around. It needs plowing first.'],
      ['If closed over 12 hours', 'Move fuel and food to Sample Town first'],
      ['Next update', '11:00 AM, or sooner if something changes'],
    ],
    call: [
      ['1', 'Sample Person D, road crew', '559-555-0105'],
      ['2', 'Sample Person E, area manager', '559-555-0106'],
      ['3', 'Sample Person F, district office', '559-555-0107'],
    ],
    told: 'Sample highway agency, Sample County OES, Sample power company, Sample highway police',
  },
  briefing: {
    title: 'Sample partner briefing',
    // Units match what the panel works out from the public NWS forecast for the same place.
    place: 'Wilsonia, in the Sierra',
    forecast: 'https://api.weather.gov/gridpoints/HNX/83,96',
    rows: { rain: '1.5 to 2.5 in', gust: '35 to 45 mph', snow: '5,500 ft' },
  },
  notes: [
    { time: '8:20 AM', who: 'Sample Person A', text: 'Water over Sample Road. Signs are up.', done: false },
    { time: '7:55 AM', who: 'Sample Person C', text: 'Fuel ordered for Sample Pump 2.', done: true },
  ],
};
