const REGIONS = [
  { name: 'Andhra Pradesh', zone: 'South East', hubs: 'Kakinada, Visakhapatnam, Bhimavaram, Nellore' },
  { name: 'Tamil Nadu', zone: 'South', hubs: 'Chennai, Thoothukudi, Rameswaram' },
  { name: 'Kerala', zone: 'South West', hubs: 'Kochi, Kollam, Kozhikode' },
  { name: 'Maharashtra', zone: 'West', hubs: 'Mumbai, Ratnagiri, Navi Mumbai' },
  { name: 'Gujarat', zone: 'North West', hubs: 'Veraval, Porbandar, Mangrol' },
  { name: 'Odisha', zone: 'East', hubs: 'Paradip, Puri, Balasore' },
  { name: 'West Bengal', zone: 'East', hubs: 'Digha, Kolkata, Haldia' },
  { name: 'All India', zone: 'National HQ', hubs: 'All regions combined' },
];

const REGION_NAMES = REGIONS.map((r) => r.name);
const BATCH_REGIONS = REGION_NAMES.filter((r) => r !== 'All India');

function normalizeRegion(value) {
  if (!value) return null;
  const match = REGION_NAMES.find((r) => r.toLowerCase() === String(value).trim().toLowerCase());
  return match || null;
}

function regionFilter(activeRegion) {
  if (!activeRegion || activeRegion === 'All India') return {};
  return { region: activeRegion };
}

module.exports = { REGIONS, REGION_NAMES, BATCH_REGIONS, normalizeRegion, regionFilter };
