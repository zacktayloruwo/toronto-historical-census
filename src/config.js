// Content and configuration for the app: topics, year narratives, guided stories, data flags.
// Narrative text draws on the THCGIS documentation report and on the data itself.

export const KIND_ORDER = ['ct', 'subunit', 'municipalities', 'fed', 'city_county'];

export const KIND_INFO = {
  ct: {
    label: 'Census tracts',
    blurb: 'Small, neighbourhood-sized areas drawn by statisticians, used from 1951 on.',
  },
  subunit: {
    label: 'Wards & places',
    blurb: 'City wards (and sometimes institutions or electoral districts), plus the villages and townships around the city.',
  },
  municipalities: {
    label: 'Municipalities',
    blurb: 'Whole cities, towns, villages and townships.',
  },
  fed: {
    label: 'Electoral districts',
    blurb: 'Federal electoral districts (ridings). These stretch north beyond today’s city, up to Stouffville Road.',
  },
  city_county: {
    label: 'City & County',
    blurb: 'The City of Toronto and the rest of York County.',
  },
};

export const UNIT_TYPE_PLURALS = {
  municipality: 'municipalities',
  municipalitypart: 'parts of municipalities',
  ward: 'city wards',
  wardpart: 'parts of wards',
  institutions: 'institutions',
  fed: 'electoral districts',
  fedpart: 'parts of electoral districts',
  county: 'counties',
  'census tract': 'census tracts',
};

export const UNIT_TYPE_LABELS = {
  municipality: 'municipality',
  municipalitypart: 'part of a municipality',
  ward: 'city ward',
  wardpart: 'part of a ward',
  institutions: 'institution',
  fed: 'electoral district',
  fedpart: 'part of an electoral district',
  county: 'county',
  'census tract': 'census tract',
};

// Theme-years to hide in the app because their numbers are in doubt, e.g.
// { 'Religion': [1991] }. None at present.
export const DATA_FLAGS = {};

/** Who the percentages of a theme are out of: 'everyone' or a smaller group. */
export function shareBase(theme, year) {
  if (theme.startsWith('Immigration') && year >= 1961) return 'immigrants';
  if (theme.endsWith('Age 15 and over')) return 'people aged 15 and over';
  if (theme.endsWith('Age 20 and over')) return 'people aged 20 and over';
  if (theme.startsWith('Occupation')) {
    if (year < 1951) return 'people with a listed job';
    return 'people in the labour force';
  }
  return 'everyone';
}

// Each topic gathers one or more census "themes". For each year the first theme that has
// data is used. `pick` lists preferred categories (t_name) to show first.
export const TOPICS = [
  {
    id: 'population',
    label: 'Population',
    icon: '\u{1F465}',
    themes: ['Population'],
    special: 'population',
    intro: 'How many people lived in each area, and how crowded it was (people per square kilometre).',
  },
  {
    id: 'religion',
    label: 'Religion',
    icon: '\u{26EA}',
    themes: ['Religion'],
    pick: ['Catholic', 'Anglican', 'Jewish', 'Unaffiliated'],
    intro: 'Religion has been asked in every census taken in a year ending in “1”. The list of faiths changes a lot: for example the United Church was created in 1925 by merging Methodists, Congregationalists and most Presbyterians.',
  },
  {
    id: 'origin',
    label: 'Ethnic origin',
    icon: '\u{1F30D}',
    themes: ['Ethnic origin (Single Response)', 'Ethnic origin (Multiple Response)'],
    pick: ['Irish', 'English', 'Italian', 'Chinese', 'Jewish', 'Black'],
    intro: 'The “origin” question tried to capture ancestry. Up to 1991 the counts are of people who gave one origin (from 1981, people who gave more than one appear as one group, “Multiple Responses”). From 1996 every origin people gave is counted, alone or with others, so shares can add up to more than 100% and can’t be compared directly with earlier years.',
    caution: true,
  },
  {
    id: 'birthplace',
    label: 'Place of birth',
    icon: '\u{2708}\u{FE0F}',
    themes: ['Immigration - Selected Places of Birth'],
    pick: ['United Kingdom', 'Italy', 'China'],
    intro: 'Where people were born. Up to 1951 this counts everyone; from 1961 on it counts immigrants only, so percentages are shares of immigrants. Country names and borders change over time, and the 1981 and 1991 censuses list only regions of birth, not single countries.',
  },
  {
    id: 'language',
    label: 'Mother tongue',
    icon: '\u{1F5E3}\u{FE0F}',
    themes: ['Language - First Language (Mother Tongue)'],
    pick: ['Italian', 'Chinese languages', 'Portuguese'],
    intro: 'The first language a person learned as a child and still understands. Included from 1961.',
  },
  {
    id: 'vismin',
    label: 'Visible minority',
    icon: '\u{1F91D}',
    themes: ['Visible Minority'],
    pick: ['South Asian', 'Chinese', 'Black'],
    intro: 'A question about race (“visible minority” groups) was first asked separately from ethnic origin in 1996. Indigenous peoples are counted separately.',
  },
  {
    id: 'indigenous',
    label: 'Indigenous identity',
    icon: '\u{1FAB6}',
    themes: ['Indigenous - Identity'],
    pick: ['Indigenous Identity Population'],
    intro: 'From 1996 the census asked separately whether a person is First Nations, Métis or Inuk. Earlier counts of Indigenous peoples are not considered accurate.',
  },
  {
    id: 'education',
    label: 'Education',
    icon: '\u{1F393}',
    themes: [
      'Education - Highest Certificate - Age 15 and over',
      'Education - Highest Level of Schooling - Age 15 and over',
      'Education - Highest Level of Schooling - Age 20 and over',
    ],
    pick: ['University degree (bachelor or higher)'],
    intro: 'Highest diploma or degree for people aged 15 and over (20 and over in 2001). Available from 1971.',
  },
  {
    id: 'occupation',
    label: 'Work',
    icon: '\u{1F6E0}\u{FE0F}',
    themes: [
      'Occupations - By Class (1871 Classification)',
      'Occupations - By Class (1881 Classification)',
      'Occupations (1861 Classification)',
      'Occupations - By Class (1921 Classification)',
      'Occupation - By Class (1950 Classification)',
      'Occupation - By Class (1960 Classification)',
      'Occupation - By Class (1971 Classification)',
      'Occupation - By Class (1980 Classification)',
      'Occupation - By Class (1991 Classification)',
      'Occupation - By Class (2001 Classification)',
      'Occupation - By Class (2006 Classification)',
      'Occupation - By Class (2011 Classification)',
      'Occupation - By Class (2016 Classification)',
      'Occupation - By Class (2021 Classification)',
    ],
    intro: 'What kind of work people did. The way jobs are grouped changes almost every census, so compare carefully.',
  },
  {
    id: 'income',
    label: 'Income',
    icon: '\u{1F4B5}',
    themes: [
      'Income - Households - All Households - Total Income',
      'Income - Individuals - Total Income',
      'Income - Individuals - Employment Income',
    ],
    special: 'income',
    intro: 'Average or median income, in dollars of the day (not adjusted for inflation), so compare areas within a year rather than across years.',
  },
];

// Short stories about each census year, focused on how the map of data changed.
export const YEAR_NOTES = {
  1851: 'Toronto is a small city of wards on the lakeshore, surrounded by the farm townships of York, Etobicoke and Scarborough. Inside the city, some institutions (like the jail and hospital) are counted separately.',
  1861: 'The village of Yorkville, just north of the city, now gets its own numbers. The city is still divided into seven wards.',
  1871: 'For a few topics, numbers are only published for federal electoral districts, which are much bigger than the city itself.',
  1881: 'New suburbs appear on the west side: Parkdale and Brockton. The city now has nine wards.',
  1891: 'Yorkville, Brockton and Parkdale have all been annexed by the City of Toronto, and the city has roughly doubled in population in ten years. The town of Weston appears to the northwest.',
  1901: 'More suburbs: East Toronto, North Toronto and Toronto Junction. Inside the city, data are published for pieces of wards cut by electoral district lines.',
  1911: 'The city has absorbed East Toronto and Toronto Junction. Mimico appears on the lakeshore. Inside the city, most numbers are only published by electoral district.',
  1921: 'North Toronto was annexed in 1912, the last big addition to the old city. Leaside and New Toronto appear. For 1921 to 1941, numbers are only published for whole municipalities.',
  1931: 'The map settles into 13 municipalities, including North York and East York (split off from York Township), Forest Hill, Swansea and Long Branch.',
  1941: 'The same 13 municipalities as 1931. Most of the land in the outer townships is still farmland.',
  1951: 'A big change: census tracts are introduced. Instead of 13 municipalities, the area is now divided into 257 neighbourhood-sized tracts. (Switch between the two using the geography buttons.) From now on there is a census every five years.',
  1961: 'In 1954 the 13 municipalities joined a new regional government, Metropolitan Toronto. Suburbs are booming, so outer tracts are huge and will be split again and again.',
  1971: 'In 1971 most households filled in the census form themselves for the first time, instead of answering an enumerator at the door.',
  1981: 'As the suburbs fill in, tracts keep being subdivided: 433 tracts now. People could now report more than one ethnic origin.',
  1986: '470 census tracts. Areas that grow get split so each tract keeps a similar number of people.',
  1991: '480 census tracts. Questions about many more languages, religions and places of birth appear.',
  1996: 'The first census with a separate “visible minority” question and a separate question about Indigenous identity. A year later, in 1997, the six Metro municipalities were merged into today’s City of Toronto.',
  2001: 'The first census of the amalgamated City of Toronto: 525 tracts.',
  2006: '527 census tracts.',
  2011: 'The long-form census was replaced by a voluntary survey (the National Household Survey) this year, so some numbers are less reliable.',
  2016: 'The mandatory long-form census returns. 572 census tracts.',
  2021: 'The most recent census in this dataset: 585 census tracts, compared with just 4 areas in 1851.',
};

// Guided stories: each step sets mode / year / topic / category and shows text.
export const STORIES = [
  {
    id: 'grow',
    title: 'Toronto grows outward',
    steps: [
      { mode: 'people', topic: 'population', year: 1851, metric: 'density', text: 'In 1851 almost everyone in today’s Toronto lived in the small city by the lake. Darker colours mean more people per square kilometre.' },
      { mode: 'people', topic: 'population', year: 1891, metric: 'density', text: 'By 1891 the city has swallowed its first suburbs. The busiest wards are still close to the harbour.' },
      { mode: 'people', topic: 'population', year: 1931, metric: 'density', text: 'By 1931 new suburbs ring the old city. The outer townships are still mostly farms, so they look pale.' },
      { mode: 'people', topic: 'population', year: 1961, metric: 'density', text: 'With census tracts we can see much more detail. In 1961 the post-war suburbs are filling in.' },
      { mode: 'people', topic: 'population', year: 2021, metric: 'density', text: 'In 2021 dense clusters of apartment towers show up all over the city, not just downtown.' },
    ],
  },
  {
    id: 'maps',
    title: 'From 4 areas to 585',
    steps: [
      { mode: 'map', year: 1851, text: 'The census tells us about places, not just people. In 1851 there are only 4 areas covering today’s Toronto (plus wards inside the city).' },
      { mode: 'map', year: 1901, text: 'New suburbs keep appearing and then being annexed by the city. Each census draws a different map.' },
      { mode: 'map', year: 1931, text: 'For 1921–1941 we only have whole municipalities, so we cannot see neighbourhoods at all.' },
      { mode: 'map', year: 1951, text: 'In 1951 census tracts arrive: 257 small areas. Now we can see neighbourhoods.' },
      { mode: 'map', year: 2021, text: 'Tracts are split as the city grows. Comparing places across time is tricky when the lines keep moving! Step back through the years on the timeline to watch them change.' },
    ],
  },
  {
    id: 'black',
    title: 'Black communities in Toronto',
    steps: [
      { mode: 'people', topic: 'origin', year: 1901, t_name: 'Black', text: 'Small Black communities appear in the census as early as 1901, especially in Ward 3 (west-central downtown) and North Toronto.' },
      { mode: 'people', topic: 'origin', year: 1921, t_name: 'Black', text: 'In 1921 an unusually large share of Mimico’s population is Black. Mimico was a railway town, so some may have worked as railway porters.' },
      { mode: 'people', topic: 'origin', year: 1961, t_name: 'Black', text: 'In 1961 there is a cluster west of downtown. The overall numbers are still small.' },
      { mode: 'people', topic: 'origin', year: 1986, t_name: 'Black', text: 'After Canada removed racial rules from immigration in the late 1960s, the Black population grew quickly. By the 1980s communities form in Weston, north Etobicoke and Scarborough.' },
      { mode: 'people', topic: 'vismin', year: 2021, t_name: 'Black', text: 'From 1996 we use the visible minority question instead. In 2021 about 1 in 10 Torontonians is Black. Notice how the two questions measure different things.' },
    ],
  },
  {
    id: 'faith',
    title: 'Faith in the city',
    steps: [
      { mode: 'people', topic: 'religion', year: 1871, t_name: 'Anglican', text: 'For a century Toronto was mostly Protestant. In 1871 more than a third of people were Anglican (Church of England).' },
      { mode: 'people', topic: 'religion', year: 1931, t_name: 'United Church', text: 'In 1925 Methodists, Congregationalists and most Presbyterians merged into the United Church. It shows up for the first time in 1931.' },
      { mode: 'people', topic: 'religion', year: 1931, t_name: 'Jewish', text: 'By the 1920s and 1930s, about 1 in 18 Torontonians was Jewish, concentrated in the old city.' },
      { mode: 'people', topic: 'religion', year: 1971, t_name: 'Catholic', text: 'After the Second World War, immigration from Italy, Portugal and elsewhere made Catholics the largest group.' },
      { mode: 'people', topic: 'religion', year: 2021, t_name: 'Unaffiliated', text: 'By 2021 the largest group reports no religion at all, and Muslims, Hindus, Sikhs and Buddhists are a growing part of the city.' },
    ],
  },
];
