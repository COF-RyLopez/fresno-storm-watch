// The choices staff pick from. Work groups are FEMA's Public Assistance categories. Equipment prices per hour come from FEMA's 2025
// Schedule of Equipment Rates (disasters declared on or after July 1, 2025), read Dec 31, 2026. Check for a newer schedule before real use.
export const LOG_TYPES = ['Log', 'Field report', 'Road', 'Pump', 'Decision', 'Safety'];
export const STEPS = ['Approved', 'Ordered', 'Arrived', 'Returned', 'Denied'];
export const COST_TYPES = ['Staff time', 'Equipment', 'Materials', 'Rental', 'Contract'];
export const WORK = {
  A: 'Debris removal', B: 'Emergency protection', C: 'Roads and bridges', D: 'Water control', E: 'Buildings and equipment', F: 'Utilities', G: 'Parks and other', Z: 'Managing the claim',
};
export const EQUIPMENT = [
  ['Pickup, 4x4 3/4 ton', 18.71, '8807'], ['Dump truck, 7 cubic yards', 55.28, '8720'], ['Dump truck, 12 cubic yards', 120.74, '8722'], ['Water truck, 2,500 gallons', 35.05, '8780'],
  ['Wheel loader, 170 hp', 116.74, '8393'], ['Backhoe loader, 14 ft', 110.03, '8572'], ['Excavator, 150 hp', 107.93, '8282'], ['Brush chipper, 130 hp', 54.11, '8202'],
  ['Trash pump, 3 in', 13.06, '8467'], ['Trash pump, 4 in', 27.38, '8466'], ['Trash pump, 6 in', 56.67, '8465'], ['Generator, 17 kW', 8.12, '8311'], ['Generator, 40 kW', 41.55, '8313'],
  ['Light tower', 8.71, '8870'], ['Message board', 11.18, '8051'], ['Arrow board', 5.15, '8050'],
];
