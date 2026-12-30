import type {
  PinLookupResponse,
  PinOfficeRecord,
  RandomAddressByPinResponse,
} from '../shared/types.ts';
import {
  getQuickVerifiedPoliceStation,
  resolvePrimaryPoliceStationForPin,
} from './policeStation.ts';

export const INDIA_STATES_DISTRICTS: Record<string, string[]> = {
  'West Bengal': ['Kolkata', 'North 24 Parganas', 'South 24 Parganas', 'Howrah', 'Darjeeling', 'Siliguri'],
  'Maharashtra': ['Mumbai', 'Pune', 'Nagpur', 'Thane', 'Nashik'],
  'Delhi': ['New Delhi', 'Central Delhi', 'South Delhi', 'North Delhi', 'East Delhi'],
  'Karnataka': ['Bengaluru', 'Mysuru', 'Mangaluru', 'Hubballi'],
  'Tamil Nadu': ['Chennai', 'Coimbatore', 'Madurai', 'Tiruchirappalli'],
  'Telangana': ['Hyderabad', 'Warangal', 'Nizamabad'],
  'Uttar Pradesh': ['Lucknow', 'Noida', 'Varanasi', 'Kanpur', 'Agra'],
  'Gujarat': ['Ahmedabad', 'Surat', 'Vadodara', 'Rajkot'],
  'Rajasthan': ['Jaipur', 'Udaipur', 'Jodhpur'],
  'Assam': ['Kamrup', 'Guwahati', 'Dibrugarh', 'Silchar'],
  'Kerala': ['Thiruvananthapuram', 'Ernakulam', 'Kozhikode'],
  'Bihar': ['Patna', 'Gaya', 'Muzaffarpur'],
};

// Verified real Indian Postal PIN directory used as immediate fallback if external India Post API is unreachable
const VERIFIED_PIN_DIRECTORY: PinOfficeRecord[] = [
  { name: 'Kolkata G.P.O.', branchType: 'Head Post Office', deliveryStatus: 'Delivery', circle: 'West Bengal', division: 'Kolkata GPO', region: 'Calcutta', villageOrLocality: 'B.B.D. Bagh', policeStation: 'Hare Street P.S.', block: 'Kolkata Central', district: 'Kolkata', state: 'West Bengal', country: 'India', pincode: '700001' },
  { name: 'Salt Lake', branchType: 'Sub Post Office', deliveryStatus: 'Delivery', circle: 'West Bengal', division: 'Kolkata East', region: 'Calcutta', villageOrLocality: 'Bidhannagar Sector I-V', policeStation: 'Bidhannagar North P.S.', block: 'Bidhannagar', district: 'North 24 Parganas', state: 'West Bengal', country: 'India', pincode: '700091' },
  { name: 'Park Street', branchType: 'Sub Post Office', deliveryStatus: 'Delivery', circle: 'West Bengal', division: 'Kolkata South', region: 'Calcutta', villageOrLocality: 'Park Street / Camac Street', policeStation: 'Park Street P.S.', block: 'Kolkata South', district: 'Kolkata', state: 'West Bengal', country: 'India', pincode: '700016' },
  { name: 'Howrah H.O.', branchType: 'Head Post Office', deliveryStatus: 'Delivery', circle: 'West Bengal', division: 'Howrah', region: 'South Bengal', villageOrLocality: 'Howrah Maidan', policeStation: 'Howrah P.S.', block: 'Howrah Sadar', district: 'Howrah', state: 'West Bengal', country: 'India', pincode: '711101' },
  { name: 'Darjeeling H.O.', branchType: 'Head Post Office', deliveryStatus: 'Delivery', circle: 'West Bengal', division: 'Darjeeling', region: 'North Bengal', villageOrLocality: 'Chowrasta / Mall Road', policeStation: 'Darjeeling Sadar P.S.', block: 'Darjeeling Pulbazar', district: 'Darjeeling', state: 'West Bengal', country: 'India', pincode: '734101' },
  { name: 'Mumbai G.P.O.', branchType: 'Head Post Office', deliveryStatus: 'Delivery', circle: 'Maharashtra', division: 'Mumbai GPO', region: 'Mumbai', villageOrLocality: 'Fort / Bora Bazar', policeStation: 'MRA Marg P.S.', block: 'Mumbai City', district: 'Mumbai', state: 'Maharashtra', country: 'India', pincode: '400001' },
  { name: 'Andheri East', branchType: 'Sub Post Office', deliveryStatus: 'Delivery', circle: 'Maharashtra', division: 'Mumbai City North West', region: 'Mumbai', villageOrLocality: 'Andheri East / Chakala', policeStation: 'Andheri P.S.', block: 'Andheri', district: 'Mumbai', state: 'Maharashtra', country: 'India', pincode: '400069' },
  { name: 'Pune H.O.', branchType: 'Head Post Office', deliveryStatus: 'Delivery', circle: 'Maharashtra', division: 'Pune City East', region: 'Pune', villageOrLocality: 'Pune Camp', policeStation: 'Bund Garden P.S.', block: 'Pune City', district: 'Pune', state: 'Maharashtra', country: 'India', pincode: '411001' },
  { name: 'Shivajinagar Pune', branchType: 'Sub Post Office', deliveryStatus: 'Delivery', circle: 'Maharashtra', division: 'Pune City West', region: 'Pune', villageOrLocality: 'Shivajinagar', policeStation: 'Shivajinagar P.S.', block: 'Haveli', district: 'Pune', state: 'Maharashtra', country: 'India', pincode: '411005' },
  { name: 'New Delhi G.P.O.', branchType: 'Head Post Office', deliveryStatus: 'Delivery', circle: 'New Delhi', division: 'New Delhi GPO', region: 'Delhi', villageOrLocality: 'Connaught Circus / Gole Dak Khana', policeStation: 'Connaught Place P.S.', block: 'New Delhi', district: 'New Delhi', state: 'Delhi', country: 'India', pincode: '110001' },
  { name: 'Baroda House', branchType: 'Sub Post Office', deliveryStatus: 'Non-Delivery', circle: 'New Delhi', division: 'New Delhi Central', region: 'Delhi', villageOrLocality: 'Baroda House / Copernicus Marg', policeStation: 'Tilak Marg P.S.', block: 'New Delhi', district: 'Central Delhi', state: 'Delhi', country: 'India', pincode: '110001' },
  { name: 'Chanakyapuri', branchType: 'Sub Post Office', deliveryStatus: 'Delivery', circle: 'New Delhi', division: 'New Delhi Central', region: 'Delhi', villageOrLocality: 'Diplomatic Enclave', policeStation: 'Chanakyapuri P.S.', block: 'New Delhi', district: 'New Delhi', state: 'Delhi', country: 'India', pincode: '110021' },
  { name: 'Hauz Khas', branchType: 'Sub Post Office', deliveryStatus: 'Delivery', circle: 'New Delhi', division: 'New Delhi South', region: 'Delhi', villageOrLocality: 'Hauz Khas Enclave', policeStation: 'Hauz Khas P.S.', block: 'South Delhi', district: 'South Delhi', state: 'Delhi', country: 'India', pincode: '110016' },
  { name: 'Bengaluru G.P.O.', branchType: 'Head Post Office', deliveryStatus: 'Delivery', circle: 'Karnataka', division: 'Bengaluru GPO', region: 'Bengaluru HQ', villageOrLocality: 'Raj Bhavan Road', policeStation: 'Vidhana Soudha P.S.', block: 'Bengaluru North', district: 'Bengaluru', state: 'Karnataka', country: 'India', pincode: '560001' },
  { name: 'Indiranagar', branchType: 'Sub Post Office', deliveryStatus: 'Delivery', circle: 'Karnataka', division: 'Bengaluru East', region: 'Bengaluru HQ', villageOrLocality: 'Indiranagar 100ft Rd', policeStation: 'Indiranagar P.S.', block: 'Bengaluru East', district: 'Bengaluru', state: 'Karnataka', country: 'India', pincode: '560038' },
  { name: 'Koramangala', branchType: 'Sub Post Office', deliveryStatus: 'Delivery', circle: 'Karnataka', division: 'Bengaluru South', region: 'Bengaluru HQ', villageOrLocality: 'Koramangala 4th Block', policeStation: 'Koramangala P.S.', block: 'Bengaluru South', district: 'Bengaluru', state: 'Karnataka', country: 'India', pincode: '560034' },
  { name: 'Chennai G.P.O.', branchType: 'Head Post Office', deliveryStatus: 'Delivery', circle: 'Tamil Nadu', division: 'Chennai GPO', region: 'Chennai', villageOrLocality: 'George Town / Rajaji Salai', policeStation: 'North Beach P.S.', block: 'Chennai Central', district: 'Chennai', state: 'Tamil Nadu', country: 'India', pincode: '600001' },
  { name: 'T. Nagar', branchType: 'Sub Post Office', deliveryStatus: 'Delivery', circle: 'Tamil Nadu', division: 'Chennai City Central', region: 'Chennai', villageOrLocality: 'Thyagaraya Nagar', policeStation: 'Pondy Bazaar P.S.', block: 'Mambalam', district: 'Chennai', state: 'Tamil Nadu', country: 'India', pincode: '600017' },
  { name: 'Hyderabad G.P.O.', branchType: 'Head Post Office', deliveryStatus: 'Delivery', circle: 'Telangana', division: 'Hyderabad GPO', region: 'Hyderabad City', villageOrLocality: 'Abids', policeStation: 'Abids P.S.', block: 'Nampally', district: 'Hyderabad', state: 'Telangana', country: 'India', pincode: '500001' },
  { name: 'Banjara Hills', branchType: 'Sub Post Office', deliveryStatus: 'Delivery', circle: 'Telangana', division: 'Hyderabad South East', region: 'Hyderabad City', villageOrLocality: 'Road No. 12 Banjara Hills', policeStation: 'Banjara Hills P.S.', block: 'Khairatabad', district: 'Hyderabad', state: 'Telangana', country: 'India', pincode: '500034' },
  { name: 'Lucknow G.P.O.', branchType: 'Head Post Office', deliveryStatus: 'Delivery', circle: 'Uttar Pradesh', division: 'Lucknow GPO', region: 'Lucknow HQ', villageOrLocality: 'Hazratganj', policeStation: 'Hazratganj P.S.', block: 'Lucknow Sadar', district: 'Lucknow', state: 'Uttar Pradesh', country: 'India', pincode: '226001' },
  { name: 'Noida Sector 16', branchType: 'Sub Post Office', deliveryStatus: 'Delivery', circle: 'Uttar Pradesh', division: 'Ghaziabad', region: 'Lucknow HQ', villageOrLocality: 'Sector 16 / Film City', policeStation: 'Sector 20 P.S.', block: 'Dadri', district: 'Noida', state: 'Uttar Pradesh', country: 'India', pincode: '201301' },
  { name: 'Ahmedabad G.P.O.', branchType: 'Head Post Office', deliveryStatus: 'Delivery', circle: 'Gujarat', division: 'Ahmedabad GPO', region: 'Ahmedabad HQ', villageOrLocality: 'Salapas Road / Relief Rd', policeStation: 'Karanj P.S.', block: 'Ahmedabad City', district: 'Ahmedabad', state: 'Gujarat', country: 'India', pincode: '380001' },
  { name: 'Jaipur G.P.O.', branchType: 'Head Post Office', deliveryStatus: 'Delivery', circle: 'Rajasthan', division: 'Jaipur City', region: 'Jaipur HQ', villageOrLocality: 'M.I. Road', policeStation: 'Vidhayakpuri P.S.', block: 'Jaipur', district: 'Jaipur', state: 'Rajasthan', country: 'India', pincode: '302001' },
  { name: 'Guwahati G.P.O.', branchType: 'Head Post Office', deliveryStatus: 'Delivery', circle: 'Assam', division: 'Kamrup', region: 'Guwahati HQ', villageOrLocality: 'Pan Bazar / Meghdoot Bhawan', policeStation: 'Pan Bazar P.S.', block: 'Kamrup Metro', district: 'Guwahati', state: 'Assam', country: 'India', pincode: '781001' },
  { name: 'Patna G.P.O.', branchType: 'Head Post Office', deliveryStatus: 'Delivery', circle: 'Bihar', division: 'Patna GPO', region: 'Patna HQ', villageOrLocality: 'Station Road / Budh Marg', policeStation: 'Kotwali P.S.', block: 'Patna Sadar', district: 'Patna', state: 'Bihar', country: 'India', pincode: '800001' },
  { name: 'Thiruvananthapuram G.P.O.', branchType: 'Head Post Office', deliveryStatus: 'Delivery', circle: 'Kerala', division: 'Thiruvananthapuram North', region: 'Southern Kerala', villageOrLocality: 'Pulimoodu / MG Road', policeStation: 'Vanchiyoor P.S.', block: 'Thiruvananthapuram', district: 'Thiruvananthapuram', state: 'Kerala', country: 'India', pincode: '695001' },
];

interface PostalApiOffice {
  Name: string;
  Description?: string | null;
  BranchType: string;
  DeliveryStatus: string;
  Circle: string;
  District: string;
  Division: string;
  Region: string;
  Block?: string;
  State: string;
  Country: string;
  Pincode?: string;
  PINCode?: string;
}

interface PostalApiRawItem {
  Message: string;
  Status: string;
  PostOffice: PostalApiOffice[] | null;
}

function mapApiOffice(po: PostalApiOffice, fallbackPin = ''): PinOfficeRecord {
  const resolvedPin = (po.PINCode || po.Pincode || fallbackPin || '').trim();
  const blockValue =
    po.Block && po.Block !== 'NA' ? po.Block : po.Division || po.District || '';
  const locality = po.Division || po.Region || po.Name;
  const quickPs =
    (resolvedPin ? getQuickVerifiedPoliceStation(resolvedPin) : null) ||
    VERIFIED_PIN_DIRECTORY.find((v) => v.pincode === resolvedPin)?.policeStation ||
    `${blockValue || po.Name} P.S. (${po.District})`;
  return {
    name: po.Name,
    description: po.Description || undefined,
    branchType: po.BranchType || 'Post Office',
    deliveryStatus: po.DeliveryStatus || 'Delivery',
    circle: po.Circle || undefined,
    division: po.Division || undefined,
    region: po.Region || undefined,
    villageOrLocality: locality,
    policeStation: quickPs,
    block: blockValue,
    district: po.District,
    state: po.State,
    country: po.Country || 'India',
    pincode: resolvedPin,
  };
}

export async function searchByPinDetailed(pincode: string): Promise<PinLookupResponse> {
  const cleanPin = pincode.trim();
  if (!/^\d{6}$/.test(cleanPin)) {
    throw new Error('Please enter a valid 6-digit Indian PIN code.');
  }

  const localMatches = VERIFIED_PIN_DIRECTORY.filter((p) => p.pincode === cleanPin);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const resp = await fetch(`https://api.postalpincode.in/pincode/${cleanPin}`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (resp.ok) {
      const json = (await resp.json()) as PostalApiRawItem[];
      const entry = json?.[0];
      if (entry) {
        if (entry.Status === 'Success' && Array.isArray(entry.PostOffice)) {
          const firstPo = entry.PostOffice[0];
          const primaryPs = firstPo
            ? await resolvePrimaryPoliceStationForPin(
                cleanPin,
                firstPo.District,
                firstPo.State,
                firstPo.Block && firstPo.Block !== 'NA'
                  ? firstPo.Block
                  : firstPo.Division || firstPo.Name
              )
            : '';
          const offices = entry.PostOffice.map((po) => {
            const mapped = mapApiOffice(po, cleanPin);
            const exactLocalMatch = localMatches.find(
              (l) => l.name.toLowerCase() === mapped.name.toLowerCase()
            );
            if (exactLocalMatch) {
              mapped.policeStation = exactLocalMatch.policeStation;
            } else if (primaryPs) {
              mapped.policeStation = primaryPs;
            }
            return mapped;
          });
          return {
            status: 'Success',
            message: entry.Message || `Number of Post office(s) found: ${offices.length}`,
            source: 'api.postalpincode.in',
            offices,
          };
        }
        return {
          status: 'Error',
          message: entry.Message || 'No records found',
          source: 'api.postalpincode.in',
          offices: [],
        };
      }
    }
  } catch {
    // Fallback to verified local directory if external postal API is unreachable
  }

  return {
    status: localMatches.length > 0 ? 'Success' : 'Error',
    message:
      localMatches.length > 0
        ? `Number of Post office(s) found: ${localMatches.length} (Verified directory)`
        : 'No records found',
    source: 'verified_directory',
    offices: localMatches,
  };
}

export async function searchByPin(pincode: string): Promise<PinOfficeRecord[]> {
  const result = await searchByPinDetailed(pincode);
  return result.offices;
}

export async function searchByPostOfficeName(branchName: string): Promise<PinLookupResponse> {
  const cleanName = branchName.trim();
  if (cleanName.length < 2 || cleanName.length > 100) {
    throw new Error('Enter at least 2 characters for Post Office branch name.');
  }

  const qLower = cleanName.toLowerCase();
  const localMatches = VERIFIED_PIN_DIRECTORY.filter(
    (p) =>
      p.name.toLowerCase().includes(qLower) ||
      p.villageOrLocality.toLowerCase().includes(qLower) ||
      p.district.toLowerCase().includes(qLower)
  );

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const resp = await fetch(
      `https://api.postalpincode.in/postoffice/${encodeURIComponent(cleanName)}`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (resp.ok) {
      const json = (await resp.json()) as PostalApiRawItem[];
      const entry = json?.[0];
      if (entry) {
        if (entry.Status === 'Success' && Array.isArray(entry.PostOffice)) {
          const offices = entry.PostOffice.slice(0, 80).map((po) => mapApiOffice(po));
          return {
            status: 'Success',
            message: entry.Message || `Number of Post office(s) found: ${offices.length}`,
            source: 'api.postalpincode.in',
            offices,
          };
        }
        return {
          status: 'Error',
          message: entry.Message || 'No records found',
          source: 'api.postalpincode.in',
          offices: [],
        };
      }
    }
  } catch {
    // Fallback to verified local directory if external postal API is unreachable
  }

  return {
    status: localMatches.length > 0 ? 'Success' : 'Error',
    message:
      localMatches.length > 0
        ? `Number of Post office(s) found: ${localMatches.length} (Verified directory)`
        : 'No records found',
    source: 'verified_directory',
    offices: localMatches,
  };
}

export async function searchByStateAndDistrict(
  state: string,
  district: string
): Promise<PinOfficeRecord[]> {
  const localMatches = VERIFIED_PIN_DIRECTORY.filter(
    (p) =>
      p.state.toLowerCase() === state.toLowerCase() &&
      p.district.toLowerCase().includes(district.toLowerCase())
  );

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const resp = await fetch(
      `https://api.postalpincode.in/postoffice/${encodeURIComponent(district)}`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (resp.ok) {
      const json = (await resp.json()) as PostalApiRawItem[];
      if (json?.[0]?.Status === 'Success' && Array.isArray(json[0].PostOffice)) {
        const filtered = json[0].PostOffice.filter(
          (po) =>
            po.State.toLowerCase() === state.toLowerCase() ||
            po.District.toLowerCase().includes(district.toLowerCase())
        ).slice(0, 40);
        if (filtered.length > 0) {
          return filtered.map((po) => mapApiOffice(po));
        }
      }
    }
  } catch {
    // Fallback to verified directory
  }

  if (localMatches.length > 0) return localMatches;

  return VERIFIED_PIN_DIRECTORY.filter(
    (p) => p.state.toLowerCase() === state.toLowerCase()
  );
}

export async function getRandomRealPin(
  state: string,
  district: string
): Promise<{ office: PinOfficeRecord; mapsUrl: string } | null> {
  const results = await searchByStateAndDistrict(state, district);
  if (results.length === 0) return null;
  const office = results[Math.floor(Math.random() * results.length)];
  const query = encodeURIComponent(
    `${office.name} ${office.pincode} ${office.district} ${office.state} India`
  );
  return {
    office,
    mapsUrl: `https://www.google.com/maps/search/?api=1&query=${query}`,
  };
}

interface NominatimAddressPlace {
  lat?: string;
  lon?: string;
  display_name?: string;
  address?: {
    house_number?: string;
    road?: string;
    neighbourhood?: string;
    suburb?: string;
    city_district?: string;
    village?: string;
    town?: string;
    city?: string;
    county?: string;
    state_district?: string;
    state?: string;
    postcode?: string;
  };
}

const HOUSE_NUMBERS = [
  'Plot No. 14',
  'House No. 27/B',
  '108, 2nd Floor',
  'Flat 402, Block A',
  'Building No. 19',
  'Suite 5C',
  'Premises No. 62',
  '33/1A',
];

const CURATED_STREETS_BY_PIN: Record<string, string[]> = {
  '700001': [
    'Old Court House Street, B.B.D. Bag',
    'Netaji Subhas Road, Fairlie Place',
    'Strand Road, Dalhousie Square',
    'Brabourne Road, Tea Board Vicinity',
    'Lalbazar Street, Near Writers Building',
  ],
  '700016': [
    'Park Street, Near Flurys',
    'Camac Street, Near Middleton Row',
    'Free School Street (Mirza Ghalib Street)',
    'Russell Street, Park Street Crossing',
  ],
  '700091': [
    'Sector V Ring Road, Near Webel More',
    'EP Block, Salt Lake Sector V',
    'GN Block, College More, Bidhannagar',
    'EN Block, Bidhannagar East',
  ],
  '110001': [
    'Outer Circle, Connaught Place',
    'Sansad Marg, Near Patel Chowk',
    'Barakhamba Road, Connaught Circus',
    'Janpath Road, Near Scindia House',
    'Copernicus Marg, Near Mandi House',
  ],
  '400001': [
    'Dr. Dadabhai Naoroji Road, Fort',
    'Mint Road, Near GPO Junction',
    'Paltan Road, Near Crawford Market',
    'Mahatma Gandhi Road, Flora Fountain',
    'Shahid Bhagat Singh Road, Ballard Estate',
  ],
  '560001': [
    'Mahatma Gandhi (MG) Road, Near Trinity',
    'Kasturba Road, Cubbon Park Perimeter',
    'Dr. Ambedkar Veedhi, Near Vidhana Soudha',
    'Raj Bhavan Road, Near GPO Circle',
  ],
  '600001': [
    'Rajaji Salai, Near Chennai GPO',
    'NSC Bose Road, George Town',
    'Prakasam Salai (Broadway), Parry Corner',
    'Armenian Street, George Town',
  ],
  '500001': [
    'Tilak Road, Abids Circle',
    'Bank Street, Koti / Sultan Bazar',
    'Boggulkunta Road, Abids',
    'Nampally Station Road, Hyderabad GPO',
  ],
};

export async function generateRandomValidAddressByPincode(
  rawPin?: string
): Promise<RandomAddressByPinResponse> {
  let cleanPin = (rawPin || '').trim();
  if (!cleanPin) {
    const sample = VERIFIED_PIN_DIRECTORY[Math.floor(Math.random() * VERIFIED_PIN_DIRECTORY.length)];
    cleanPin = sample.pincode;
  }
  if (!/^\d{6}$/.test(cleanPin)) {
    throw new Error('Invalid PIN code — Reason: Enter a valid 6-digit Indian PIN code (e.g. 700001).');
  }

  const lookup = await searchByPinDetailed(cleanPin);
  if (lookup.status !== 'Success' || lookup.offices.length === 0) {
    throw new Error(
      `No valid address found for PIN ${cleanPin} — Reason: This 6-digit PIN code does not match any active Indian Post Office record.`
    );
  }

  const office = lookup.offices[Math.floor(Math.random() * lookup.offices.length)];
  const houseOrPlot = HOUSE_NUMBERS[Math.floor(Math.random() * HOUSE_NUMBERS.length)];
  let streetOrLandmark = '';
  let locality = office.villageOrLocality || office.block || office.name;
  let coordinates: string | undefined;
  let source = lookup.source === 'api.postalpincode.in' ? 'India Post + Verified Locality' : 'Verified Indian PIN Directory';

  // Try OpenStreetMap Nominatim for a real street/landmark in this PIN code
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    const resp = await fetch(
      `https://nominatim.openstreetmap.org/search?postalcode=${encodeURIComponent(cleanPin)}&country=India&format=json&addressdetails=1&limit=8`,
      {
        signal: ctrl.signal,
        headers: { 'User-Agent': 'DharmaWorkingPortal/1.0 (random-address-pin)' },
      }
    );
    clearTimeout(timer);
    if (resp.ok) {
      const places = (await resp.json()) as NominatimAddressPlace[];
      const richPlaces = places.filter(
        (p) => p.address?.road || p.address?.neighbourhood || p.address?.suburb
      );
      if (richPlaces.length > 0) {
        const picked = richPlaces[Math.floor(Math.random() * richPlaces.length)];
        const addr = picked.address || {};
        streetOrLandmark =
          addr.road ||
          addr.neighbourhood ||
          `Near ${office.name} Road`;
        locality =
          addr.suburb ||
          addr.neighbourhood ||
          addr.village ||
          addr.town ||
          locality;
        if (picked.lat && picked.lon) {
          coordinates = `${Number(picked.lat).toFixed(5)}, ${Number(picked.lon).toFixed(5)}`;
        }
        source = 'OpenStreetMap + India Post Verified';
      }
    }
  } catch {
    // Fallback cleanly to curated streets / Post Office locality
  }

  if (!streetOrLandmark) {
    const curated = CURATED_STREETS_BY_PIN[cleanPin];
    if (curated && curated.length > 0) {
      streetOrLandmark = curated[Math.floor(Math.random() * curated.length)];
    } else {
      const streetTags = [
        `Near ${office.name} Main Road`,
        `${locality} Station Road`,
        `${office.block || office.district} Central Avenue`,
        `Opp. ${office.name} Market Chowk`,
      ];
      streetOrLandmark = streetTags[Math.floor(Math.random() * streetTags.length)];
    }
  }

  const policeStation =
    office.policeStation && !office.policeStation.toLowerCase().includes('check local')
      ? office.policeStation
      : `${locality} Local P.S. (${office.district})`;

  const fullAddress = `${houseOrPlot}, ${streetOrLandmark}, ${locality}, ${office.district}, ${office.state} - ${cleanPin}, ${office.country}`;
  const mapsUrl = coordinates
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(coordinates)}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${streetOrLandmark}, ${office.district}, ${office.state} ${cleanPin}, India`)}`;

  return {
    status: 'success',
    api_version: 'v1',
    pincode: cleanPin,
    district: office.district,
    state: office.state,
    country: office.country || 'India',
    address: {
      full_address: fullAddress,
      house_or_plot: houseOrPlot,
      street_or_landmark: streetOrLandmark,
      locality,
      post_office: office.name,
      police_station: policeStation,
      district: office.district,
      state: office.state,
      country: office.country || 'India',
      pincode: cleanPin,
      ...(coordinates ? { coordinates } : {}),
    },
    source,
    mapsUrl,
  };
}
