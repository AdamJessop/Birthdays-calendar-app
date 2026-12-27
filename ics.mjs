// Pure functions: validate the saved data and turn it into an iCalendar feed.

const YEARS_BACK = 1;
const YEARS_AHEAD = 10;

// RFC 7986 only allows CSS colour *names* in COLOR, so groups pick from these.
export const COLOURS = {
  tomato: '#ff6347',
  orange: '#ffa500',
  gold: '#ffd700',
  mediumseagreen: '#3cb371',
  turquoise: '#40e0d0',
  dodgerblue: '#1e90ff',
  mediumpurple: '#9370db',
  hotpink: '#ff69b4',
  sienna: '#a0522d',
  slategray: '#708090',
};

const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const pad = (n) => String(n).padStart(2, '0');

function text(value, what) {
  if (typeof value !== 'string' || !value.trim() || value.length > 80)
    throw new Error(`${what} must be 1 to 80 characters`);
  return value.trim();
}

function id(value) {
  if (typeof value !== 'string' || !/^[a-z0-9-]{1,64}$/.test(value))
    throw new Error('Invalid id');
  return value;
}

function assertUniqueIds(items) {
  if (new Set(items.map((i) => i.id)).size !== items.length)
    throw new Error('Duplicate id');
}

/** Returns a clean copy of { groups, people }, or throws a readable Error. */
export function validate(input, now = new Date()) {
  if (!Array.isArray(input?.groups) || !Array.isArray(input?.people))
    throw new Error('Expected groups and people');

  const groups = input.groups.map((g) => {
    if (!Object.hasOwn(COLOURS, g?.colour)) throw new Error('Unknown colour');
    if (g.id === 'all') throw new Error('Invalid id');
    return { id: id(g.id), name: text(g.name, 'Group name'), colour: g.colour };
  });
  assertUniqueIds(groups);

  const people = input.people.map((p) => {
    const name = text(p?.name, 'Name');
    const { day, month } = p;
    const year = p.year ?? null;
    if (!groups.some((g) => g.id === p.group))
      throw new Error(`${name} needs a group`);
    if (
      year !== null &&
      (!Number.isInteger(year) || year < 1900 || year > now.getFullYear())
    )
      throw new Error(`Check the birth year for ${name}`);
    if (
      !Number.isInteger(month) ||
      month < 1 ||
      month > 12 ||
      !Number.isInteger(day) ||
      day < 1 ||
      day > daysIn(year ?? 2000, month)
    )
      throw new Error(`That date does not exist for ${name}`);
    return { id: id(p.id), name, day, month, year, group: p.group };
  });
  assertUniqueIds(people);

  return { groups, people };
}

const escapeText = (s) =>
  s
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');

/** Folds to at most 75 bytes per line without splitting a character. */
function fold(line) {
  let out = '';
  let size = 0;
  for (const char of line) {
    const bytes = Buffer.byteLength(char);
    if (size + bytes > 75) {
      out += '\r\n ';
      size = 1;
    }
    out += char;
    size += bytes;
  }
  return out;
}

function birthdayEvent(person, group, year, stamp) {
  // 29 February birthdays fall on the 28th in other years.
  const day =
    person.month === 2 && person.day === 29 && !isLeap(year) ? 28 : person.day;
  const next = new Date(Date.UTC(year, person.month - 1, day + 1));
  const title =
    person.year === null
      ? `🎂 ${person.name}'s birthday`
      : `🎂 ${person.name} turns ${year - person.year}`;
  return [
    'BEGIN:VEVENT',
    `UID:${person.id}-${year}@birthday-calendar`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${year}${pad(person.month)}${pad(day)}`,
    `DTEND;VALUE=DATE:${next.getUTCFullYear()}${pad(next.getUTCMonth() + 1)}${pad(next.getUTCDate())}`,
    `SUMMARY:${escapeText(title)}`,
    `CATEGORIES:${escapeText(group.name)}`,
    `COLOR:${group.colour}`,
    'TRANSP:TRANSPARENT',
    'END:VEVENT',
  ];
}

/**
 * One event per person per year: a single yearly RRULE event has a fixed
 * title, so it could not show the new age each year.
 */
export function buildIcs({ groups, people }, groupId = null, now = new Date()) {
  const only = groups.find((g) => g.id === groupId);
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Birthday Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(only ? `${only.name} birthdays` : 'Birthdays')}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT12H',
    'X-PUBLISHED-TTL:PT12H',
  ];
  if (only)
    lines.push(
      `COLOR:${only.colour}`,
      `X-APPLE-CALENDAR-COLOR:${COLOURS[only.colour]}`,
    );

  const thisYear = now.getFullYear();
  for (const person of people) {
    if (only && person.group !== only.id) continue;
    const group = groups.find((g) => g.id === person.group);
    const first = Math.max(thisYear - YEARS_BACK, (person.year ?? 0) + 1);
    for (let year = first; year <= thisYear + YEARS_AHEAD; year++)
      lines.push(...birthdayEvent(person, group, year, stamp));
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
