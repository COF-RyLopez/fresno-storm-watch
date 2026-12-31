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
  // Minutes from now, so the practice event always looks like it is under way.
  record: {
    people: [
      ['Sample Person A', 'Operations Section Chief', 'Sample County Roads', -310],
      ['Sample Person C', 'Logistics Section Chief', 'Sample County Public Works', -290],
      ['Sample Person D', 'Public Information Officer', 'Sample County OES', -175],
    ],
    events: [
      [-300, 'Road', 'Water over Sample Road. Signs are up.', 'Sample Person A'],
      [-240, 'Pump', 'Sample Pump 2 is low on fuel.', 'Sample Person C'],
      [-120, 'Field report', 'Sample Creek is near the top of its bank at Sample Bridge. Photo taken.', 'Sample Person A'],
      [-95, 'Verified', 'Sample Creek report confirmed by the sample road crew.', 'Sample Person D'],
      [-40, 'Pump', 'Sample Pump 2 is refueled and running.', 'Sample Person C'],
    ],
    // What is being tracked: text, owner, minutes until due, done.
    items: [
      ['Check Sample Road again', 'Sample Person A', -25, false],
      ['Fill sandbags at Sample Yard', 'Sample Person C', 60, false],
      ['Refuel Sample Pump 2', 'Sample Person C', -40, true],
    ],
    // What, how many, where, who fills it, minutes until due, state.
    requests: [
      ['Sandbags', '500', 'Sample Yard', 'Sample Person C', 150, 'Ordered'],
      ['Snow plow', '1', 'Sample Road', 'Sample Highway Agency', 90, 'Asked for'],
    ],
    // What, where, work group, first estimate in dollars.
    damage: [['Shoulder washed out, one lane', 'Sample Road', 'C', 45000], ['Sample Pump 2 control box wet', 'Sample Yard', 'D', 6000]],
    // What, type, work group, who, quantity, unit, price each.
    costs: [
      ['Barricades and signs on Sample Road', 'Staff time', 'B', 'Sample Person K', 6, 'hours', 48],
      ['Dump truck, 12 cubic yards', 'Equipment', 'B', 'Sample Person K', 6, 'hours', 120.74],
      ['Sandbags', 'Materials', 'B', 'Sample Supply Company', 500, 'bags', 0.6],
    ],
  },
};
