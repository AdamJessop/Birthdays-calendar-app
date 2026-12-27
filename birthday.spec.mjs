import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { buildIcs, validate } from './ics.mjs';
import { createApp } from './server.mjs';

const NOW = new Date('2026-06-01T12:00:00Z');
const groups = [
  { id: 'family', name: 'Family', colour: 'tomato' },
  { id: 'friends', name: 'Friends', colour: 'dodgerblue' },
];
const person = (p) => ({
  id: 'p1',
  name: 'Sam',
  day: 14,
  month: 3,
  year: 1986,
  group: 'family',
  ...p,
});
const ics = (people, group) => buildIcs({ groups, people }, group, NOW);

test('the age goes up each year, with a stable UID per year', () => {
  const out = ics([person()]);
  assert.match(
    out,
    /UID:p1-2026@.*\r\nDTSTAMP:20260601T120000Z\r\nDTSTART;VALUE=DATE:20260314\r\nDTEND;VALUE=DATE:20260315\r\nSUMMARY:🎂 Sam turns 40\r\n/,
  );
  assert.match(out, /DTSTART;VALUE=DATE:20270314[\s\S]*?Sam turns 41/);
  assert.equal(out.match(/BEGIN:VEVENT/g).length, 12);
});

test('29 February falls on the 28th outside leap years', () => {
  const out = ics([person({ day: 29, month: 2, year: 2000 })]);
  assert.match(out, /DATE:20270228\r\nDTEND;VALUE=DATE:20270301/);
  assert.match(out, /DATE:20280229\r\nDTEND;VALUE=DATE:20280301/);
});

test('31 December ends in the next year', () => {
  assert.match(
    ics([person({ day: 31, month: 12 })]),
    /DATE:20261231\r\nDTEND;VALUE=DATE:20270101/,
  );
});

test('no birth year means no age, and a new baby starts at 1', () => {
  assert.match(ics([person({ year: null })]), /Sam's birthday/);
  const baby = ics([person({ year: 2026 })]);
  assert.doesNotMatch(baby, /turns 0/);
  assert.match(baby, /turns 1\r/);
});

test('a group feed has only its people and its colour', () => {
  const out = ics(
    [person(), person({ id: 'p2', name: 'Alex', group: 'friends' })],
    'friends',
  );
  assert.match(out, /Alex/);
  assert.doesNotMatch(out, /Sam/);
  assert.match(out, /COLOR:dodgerblue/);
});

test('names are escaped and long lines are folded by bytes', () => {
  const out = ics([person({ name: 'Zoë, "Zo"; ' + 'é'.repeat(60) })]);
  assert.match(out, /Zoë\\, "Zo"\\;/);
  for (const line of out.split('\r\n'))
    assert.ok(Buffer.byteLength(line) <= 75);
});

test('bad data is refused', () => {
  const bad = (p) => () => validate({ groups, people: [person(p)] }, NOW);
  assert.throws(bad({ day: 31, month: 4 }), /does not exist/);
  assert.throws(bad({ day: 29, month: 2, year: 2001 }), /does not exist/);
  assert.throws(bad({ year: 2030 }), /birth year/);
  assert.throws(bad({ name: ' ' }), /Name/);
  assert.throws(bad({ group: 'nope' }), /group/);
  assert.doesNotThrow(bad({ day: 29, month: 2, year: null }));
});

let dir, server, base;
const headers = {
  Authorization: `Basic ${Buffer.from('me:pässword').toString('base64')}`,
  'Content-Type': 'application/json',
};
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'birthdays-'));
  server = createApp({ dir, password: 'pässword' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  rmSync(dir, { recursive: true });
});

test('the list needs the password; the feed needs only its secret link', async () => {
  assert.equal((await fetch(base)).status, 401);
  assert.equal((await fetch(`${base}/api/data`)).status, 401);
  assert.equal((await fetch(`${base}/feed/wrong/all.ics`)).status, 404);

  const { token, revision } = await (
    await fetch(`${base}/api/data`, { headers })
  ).json();
  const put = () =>
    fetch(`${base}/api/data`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ revision, groups, people: [person()] }),
    });
  assert.equal((await put()).status, 200);
  assert.equal((await put()).status, 409, 'stale edits are refused');

  const feed = await fetch(`${base}/feed/${token}/family.ics`);
  assert.equal(feed.status, 200);
  assert.match(feed.headers.get('content-type'), /^text\/calendar/);
  assert.match(await feed.text(), /Sam turns/);

  const reopened = createApp({ dir, password: 'x' });
  await new Promise((r) => reopened.listen(0, '127.0.0.1', r));
  const again = await fetch(
    `http://127.0.0.1:${reopened.address().port}/feed/${token}/all.ics`,
  );
  assert.match(await again.text(), /Sam turns/, 'data survives a restart');
  reopened.close();
});
