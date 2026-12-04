// Illustrative sample records used by scripts/seed.js. Locations are real Chennai localities; complaints are fictional.
const DEPARTMENTS = [
  { name: 'Roads & Transport', code: 'RDT', categories: ['Roads & Potholes'], slaDays: 7 },
  { name: 'Water Supply', code: 'WTR', categories: ['Water Supply & Leakage'], slaDays: 4 },
  { name: 'Solid Waste Management', code: 'SWM', categories: ['Waste Management'], slaDays: 3 },
  { name: 'Stormwater & Sanitation', code: 'SWD', categories: ['Drainage & Sanitation'], slaDays: 5 },
  { name: 'Electrical Services', code: 'ELC', categories: ['Streetlights & Electricity'], slaDays: 3 },
  { name: 'Public Works', code: 'PWD', categories: ['Public Infrastructure'], slaDays: 10 },
  { name: 'General Administration', code: 'GAD', categories: ['Other Civic Issues'], slaDays: 7 },
];
const OFFICERS = [
  ['K. Aravind', 'aravind.k', 'RDT'], ['S. Karthik', 'karthik.s', 'RDT'], ['M. Priya', 'priya.m', 'WTR'], ['V. Dinesh', 'dinesh.v', 'SWM'],
  ['R. Nandhini', 'nandhini.r', 'SWD'], ['P. Suresh', 'suresh.p', 'SWD'], ['L. Revathi', 'revathi.l', 'ELC'], ['T. Arjun', 'arjun.t', 'PWD'], ['G. Kavitha', 'kavitha.g', 'GAD'],
];
const PENDING_OFFICER = ['S. Harini', 'harini.s', 'WTR'];
const CITIZENS = ['Ananya Krishnan', 'Rahul Venkatesh', 'Divya Raghavan', 'Mohammed Imran', 'Lakshmi Narayanan', 'Vignesh Subramanian', 'Sneha Balaji', 'Arun Prakash', 'Fathima Begum', 'Suresh Kumar', 'Janani Murugan', 'Prakash Rajan', 'Nisha Thomas', 'Karthik Iyer'];

// [area, site name, lat, lon, spread(deg), weight, {category: weight}]
const SITES = [
  ['Velachery', 'Velachery Main Road, near Vijayanagar bus stand', 12.9792, 80.2210, 0.0008, 15, { 'Drainage & Sanitation': 7, 'Roads & Potholes': 2, 'Waste Management': 1 }],
  ['Velachery', 'Taramani Link Road', 12.9930, 80.2200, 0.0015, 4, { 'Roads & Potholes': 2, 'Streetlights & Electricity': 2 }],
  ['Pallavaram', 'GST Road, near Pallavaram flyover', 12.9680, 80.1490, 0.0008, 15, { 'Roads & Potholes': 8, 'Waste Management': 1, 'Streetlights & Electricity': 1 }],
  ['Pallavaram', 'Pammal Main Road', 12.9750, 80.1360, 0.0015, 5, { 'Water Supply & Leakage': 2, 'Waste Management': 2 }],
  ['Chromepet', 'Chromepet Bus Stand', 12.9516, 80.1405, 0.0010, 8, { 'Roads & Potholes': 3, 'Waste Management': 3, 'Public Infrastructure': 2 }],
  ['Tambaram', 'Tambaram Market, Sanatorium', 12.9249, 80.1130, 0.0008, 14, { 'Waste Management': 8, 'Drainage & Sanitation': 2 }],
  ['Tambaram', 'Selaiyur Main Road', 12.9070, 80.1400, 0.0015, 4, { 'Roads & Potholes': 2, 'Water Supply & Leakage': 1 }],
  ['Adyar', 'Lattice Bridge Road', 13.0120, 80.2570, 0.0008, 12, { 'Water Supply & Leakage': 8, 'Roads & Potholes': 1 }],
  ['Besant Nagar', 'Besant Nagar 4th Avenue', 13.0000, 80.2660, 0.0015, 5, { 'Waste Management': 2, 'Streetlights & Electricity': 2 }],
  ['Porur', 'Porur Junction, Mount Poonamallee Road', 13.0380, 80.1570, 0.0008, 13, { 'Streetlights & Electricity': 8, 'Roads & Potholes': 2 }],
  ['Ramapuram', 'Ramapuram, Mount-Poonamallee Road', 13.0330, 80.1750, 0.0015, 4, { 'Drainage & Sanitation': 2, 'Water Supply & Leakage': 1 }],
  ['Anna Nagar', 'Anna Nagar 2nd Avenue', 13.0850, 80.2100, 0.0015, 6, { 'Waste Management': 2, 'Roads & Potholes': 2, 'Public Infrastructure': 1 }],
  ['Anna Nagar', 'Thirumangalam Road', 13.0900, 80.2020, 0.0015, 4, { 'Streetlights & Electricity': 2, 'Other Civic Issues': 1 }],
  ['T. Nagar', 'Pondy Bazaar', 13.0418, 80.2341, 0.0010, 8, { 'Public Infrastructure': 3, 'Waste Management': 3, 'Other Civic Issues': 1 }],
  ['T. Nagar', 'North Usman Road', 13.0440, 80.2330, 0.0012, 4, { 'Roads & Potholes': 2, 'Drainage & Sanitation': 1 }],
  ['Guindy', 'Guindy Industrial Estate', 13.0090, 80.2150, 0.0015, 5, { 'Roads & Potholes': 2, 'Streetlights & Electricity': 2, 'Other Civic Issues': 1 }],
  ['Perungudi', 'OMR, near Perungudi toll plaza', 12.9650, 80.2460, 0.0010, 9, { 'Roads & Potholes': 4, 'Drainage & Sanitation': 3 }],
  ['Sholinganallur', 'OMR signal, Sholinganallur', 12.9010, 80.2279, 0.0012, 6, { 'Streetlights & Electricity': 3, 'Drainage & Sanitation': 2 }],
  ['Mylapore', 'North Mada Street, Mylapore', 13.0338, 80.2697, 0.0010, 7, { 'Waste Management': 3, 'Public Infrastructure': 2, 'Water Supply & Leakage': 1 }],
  ['Mylapore', 'Luz Corner', 13.0340, 80.2610, 0.0012, 4, { 'Roads & Potholes': 2, 'Other Civic Issues': 1 }],
  ['Kodambakkam', 'Power House Road', 13.0510, 80.2220, 0.0012, 5, { 'Streetlights & Electricity': 3, 'Drainage & Sanitation': 1 }],
  ['Medavakkam', 'Medavakkam Junction', 12.9229, 80.1925, 0.0010, 7, { 'Drainage & Sanitation': 4, 'Roads & Potholes': 2 }],
  ['Saidapet', 'Saidapet Bridge', 13.0210, 80.2230, 0.0012, 5, { 'Water Supply & Leakage': 3, 'Roads & Potholes': 1 }],
  ['Ambattur', 'Ambattur Industrial Estate', 13.0980, 80.1620, 0.0015, 5, { 'Roads & Potholes': 3, 'Waste Management': 1 }],
  ['Thiruvanmiyur', 'ECR near Thiruvanmiyur MRTS', 12.9830, 80.2590, 0.0012, 5, { 'Waste Management': 3, 'Public Infrastructure': 1 }],
  ['Kilpauk', 'Poonamallee High Road, Kilpauk', 13.0780, 80.2420, 0.0012, 4, { 'Public Infrastructure': 2, 'Other Civic Issues': 1 }],
  ['Washermanpet', 'Old Washermanpet', 13.1150, 80.2850, 0.0015, 5, { 'Drainage & Sanitation': 3, 'Waste Management': 1 }],
  ['Pallikaranai', 'Pallikaranai marsh road', 12.9380, 80.2150, 0.0012, 6, { 'Drainage & Sanitation': 3, 'Waste Management': 2 }],
];

// Several phrasings per category so near-duplicates are written in different words.  {s} = site
const T = {
  'Roads & Potholes': [
    ['Deep pothole near {s}', 'There is a large pothole on the road near {s}. Two wheelers swerve to avoid it and it is dangerous at night.'],
    ['Road has a deep hole', 'The road beside {s} has a deep hole that has been growing since the last rain. Vehicles are slowing down and risking accidents.'],
    ['Road surface badly damaged', 'The tar on the road at {s} has come off and there are several craters. Please resurface the road.'],
    ['Potholes causing traffic jam', 'Multiple potholes at {s} are causing traffic to crawl during office hours. Commuters are facing severe delays.'],
    ['Damaged speed breaker', 'The speed breaker near {s} is broken and uneven. Vehicles are getting damaged and children cross here.'],
    ['Footpath broken and unsafe', 'The footpath near {s} is cracked and slabs are missing. Elderly people and school children find it hard to walk.'],
    ['Road caved in after pipe work', 'The road at {s} has sunk after recent digging work and the pit has not been refilled properly.'],
  ],
  'Water Supply & Leakage': [
    ['Water pipe leaking', 'Drinking water pipe is leaking continuously near {s}. Clean water is flowing onto the road and being wasted.'],
    ['Burst water main', 'A water main has burst near {s}. The road is wet and the supply to nearby houses has dropped.'],
    ['No water supply for two days', 'Residents near {s} have not received water supply for two days. The tap pressure was already very low.'],
    ['Muddy contaminated water in taps', 'The water coming in the taps near {s} is muddy and smells bad. Families are worried about drinking it.'],
    ['Leak from underground pipeline', 'There is seepage from the underground pipeline at {s}. The leak has been there for over a week.'],
    ['Overflowing public water tank', 'The public overhead tank near {s} keeps overflowing every morning and wasting a lot of water.'],
  ],
  'Waste Management': [
    ['Garbage not collected', 'Garbage has not been collected for several days near {s}. The bin is overflowing and there is a strong smell.'],
    ['Waste dumped on roadside', 'People are dumping waste on the roadside at {s}. A big heap has formed and stray dogs are scattering it.'],
    ['Overflowing garbage bin', 'The garbage bin at {s} is overflowing and plastic is spilling on to the road. Please arrange for clearance.'],
    ['Uncleared rubbish heap', 'A heap of rubbish near {s} has not been cleared for a week. Mosquitoes and rats are increasing.'],
    ['Burning of garbage', 'Someone is burning garbage near {s} every evening and the smoke is affecting residents.'],
    ['Street sweeping not done', 'The street near {s} has not been swept for many days and litter is piling up.'],
  ],
  'Drainage & Sanitation': [
    ['Drain blocked and overflowing', 'The storm drain near {s} is blocked and dirty water is overflowing on to the road.'],
    ['Waterlogging after rain', 'Whenever it rains, water stagnates near {s} and the street gets flooded. Vehicles cannot pass for hours.'],
    ['Open manhole', 'A manhole cover is missing near {s}. It is a serious danger for pedestrians and two wheelers, especially at night.'],
    ['Sewage overflow on the street', 'Sewage is overflowing from the manhole at {s} and flowing across the street. The smell is unbearable.'],
    ['Street flooded and drain choked', 'The drain at {s} is choked with silt and plastic, so the whole street is flooded after even light rain.'],
    ['Stagnant water breeding mosquitoes', 'Stagnant drainage water near {s} has been standing for days and mosquitoes are breeding. Residents are falling sick.'],
  ],
  'Streetlights & Electricity': [
    ['Streetlight not working', 'The street light near {s} has not been working for many days and the whole stretch is dark at night.'],
    ['Streetlights off in entire lane', 'All the street lamps near {s} are off. Women and elderly people are afraid to walk here after dark.'],
    ['Flickering streetlight', 'The light pole at {s} keeps flickering and switching off. Please repair or replace the lamp.'],
    ['Exposed electric wires hanging', 'Electric wires are hanging low near {s} and sparking when it rains. This is a risk to pedestrians.'],
    ['Damaged light pole leaning', 'A streetlight pole near {s} is leaning dangerously after a vehicle hit it.'],
    ['Transformer making sparks', 'The transformer at {s} makes loud noise and sparks at night. Residents are worried about a fire.'],
  ],
  'Public Infrastructure': [
    ['Broken bus shelter', 'The bus shelter at {s} is damaged and the roof is falling. Commuters have no protection from sun and rain.'],
    ['Park bench and railing damaged', 'The benches and railing in the park near {s} are broken and unsafe for children and senior citizens.'],
    ['Public toilet in poor condition', 'The public toilet near {s} is locked or dirty and the doors are broken. It needs urgent repair.'],
    ['Collapsed compound wall', 'A portion of the public compound wall near {s} has collapsed and bricks are lying on the footpath.'],
    ['Damaged signboard and fencing', 'The road signboard and fencing at {s} are damaged and nobody can read the directions.'],
    ['Playground equipment broken', 'Swings and slides in the playground near {s} are broken and rusted. Children can get hurt.'],
  ],
  'Other Civic Issues': [
    ['Stray dog menace', 'A pack of stray dogs near {s} is chasing pedestrians and children. Please take action.'],
    ['Illegal hoardings on the road', 'Large illegal hoardings have been put up at {s} blocking visibility for drivers.'],
    ['Fallen tree blocking lane', 'A tree has fallen near {s} after the wind and is blocking half of the lane.'],
    ['Encroachment on footpath', 'Shops have encroached on the footpath at {s} and people are forced to walk on the road.'],
    ['Loud noise from late night events', 'Loudspeakers are used late into the night near {s}, disturbing students and elderly residents.'],
  ],
};
const RESOLUTION = {
  'Roads & Potholes': ['Filled the potholes with hot mix and compacted the surface.', 'Resurfaced the damaged stretch and repainted the markings.'],
  'Water Supply & Leakage': ['Replaced the damaged pipe section and restored supply after pressure testing.', 'Repaired the leaking joint and flushed the line.'],
  'Waste Management': ['Cleared the accumulated waste and increased collection frequency for the street.', 'Removed the heap and placed an additional bin.'],
  'Drainage & Sanitation': ['Desilted the drain and cleared the blockage; flow verified.', 'Fixed the manhole cover and cleaned the sewer line.'],
  'Streetlights & Electricity': ['Replaced the faulty lamp and repaired the wiring; lights working.', 'Replaced the damaged pole and re-energised the circuit.'],
  'Public Infrastructure': ['Repaired the damaged structure and made the area safe.', 'Replaced broken fittings and completed repainting.'],
  'Other Civic Issues': ['Issue inspected and addressed by the concerned team.', 'Cleared the obstruction and coordinated with the local body.'],
};
const FEEDBACK = ['Quick action, thank you.', 'Resolved properly and the team kept me informed.', 'Fixed, but it took longer than expected.', 'Work was done well.', 'Good response from the officer.', 'The same problem is starting to return, please monitor.', ''];
module.exports = { DEPARTMENTS, OFFICERS, PENDING_OFFICER, CITIZENS, SITES, T, RESOLUTION, FEEDBACK };
