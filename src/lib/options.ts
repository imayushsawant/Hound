// Curated locations, not live vacancy counts. Keep country ordering independent of hiring trends.
export const TECH_CITIES: Record<string, string[]> = {
  India: [
    "Bengaluru",
    "Hyderabad",
    "Pune",
    "Mumbai",
    "Delhi",
    "Gurugram",
    "Noida",
    "Chennai",
    "Kolkata",
    "Ahmedabad",
    "Kochi",
    "Coimbatore",
    "Indore",
    "Jaipur",
    "Chandigarh",
    "Thiruvananthapuram",
  ],
  "United States": [
    "San Francisco",
    "New York",
    "Seattle",
    "Austin",
    "Boston",
    "San Jose",
    "Los Angeles",
    "Chicago",
    "Denver",
    "Atlanta",
    "Raleigh",
  ],
  "United Kingdom": [
    "London",
    "Cambridge",
    "Manchester",
    "Edinburgh",
    "Bristol",
  ],
  Canada: ["Toronto", "Vancouver", "Montreal", "Ottawa", "Waterloo"],
  Germany: ["Berlin", "Munich", "Hamburg", "Frankfurt", "Stuttgart"],
  Netherlands: ["Amsterdam", "Eindhoven", "Rotterdam", "Utrecht"],
  France: ["Paris", "Lyon", "Toulouse"],
  Spain: ["Barcelona", "Madrid", "Valencia"],
  Ireland: ["Dublin", "Cork", "Galway"],
  Sweden: ["Stockholm", "Gothenburg", "Malmö"],
  Switzerland: ["Zurich", "Lausanne", "Geneva"],
  Poland: ["Warsaw", "Kraków", "Wrocław"],
  Portugal: ["Lisbon", "Porto"],
  Australia: ["Sydney", "Melbourne", "Brisbane", "Perth"],
  "New Zealand": ["Auckland", "Wellington"],
  Singapore: ["Singapore"],
  Japan: ["Tokyo", "Osaka", "Fukuoka"],
  "South Korea": ["Seoul", "Busan"],
  China: ["Beijing", "Shanghai", "Shenzhen", "Hangzhou"],
  "United Arab Emirates": ["Dubai", "Abu Dhabi"],
  Israel: ["Tel Aviv", "Haifa"],
  Brazil: ["São Paulo", "Rio de Janeiro", "Florianópolis"],
  Mexico: ["Mexico City", "Guadalajara", "Monterrey"],
  Nigeria: ["Lagos", "Abuja"],
  "South Africa": ["Cape Town", "Johannesburg"],
  Kenya: ["Nairobi"],
  Indonesia: ["Jakarta", "Bandung"],
  Malaysia: ["Kuala Lumpur", "Penang"],
  Vietnam: ["Ho Chi Minh City", "Hanoi", "Da Nang"],
  Philippines: ["Manila", "Cebu"],
  Pakistan: ["Karachi", "Lahore", "Islamabad"],
  Bangladesh: ["Dhaka"],
};
const codes =
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW";
const names = new Intl.DisplayNames(["en"], { type: "region" });
export const COUNTRIES = codes
  .split(" ")
  .map((code) => names.of(code)!)
  .sort((a, b) => a.localeCompare(b));
export const SOURCE_GROUPS = {
  "Job platforms": [
    "LinkedIn",
    "Naukri",
    "Indeed",
    "Wellfound",
    "Glassdoor",
    "Internshala",
    "Instahyre",
    "Cutshort",
  ],
  "Direct applications": [
    "Company website",
    "Career portal",
    "Campus placement",
  ],
  "People & communities": [
    "Referral",
    "Recruiter outreach",
    "Cold outreach",
    "WhatsApp channels",
    "Telegram channels",
    "Discord community",
  ],
  Other: ["Other"],
};
export function locationGroups(country: string) {
  const local = (TECH_CITIES[country] || []).map(
    (city) => `${city}, ${country}`,
  );
  const global = Object.entries(TECH_CITIES)
    .filter(([name]) => name !== country)
    .flatMap(([name, cities]) => cities.map((city) => `${city}, ${name}`));
  return { local, global };
}
