import test from 'node:test';
import assert from 'node:assert/strict';
import {
  draftProblems, forbiddenIn, campaignPayload, tooCloseTo, defaultScheduleAt, composeHaulCopy, ebayTime, WELCOME_COPY,
} from './newsletter-core.ts';

const NOW = new Date('2026-12-20T02:30:00Z');
const ids = (n: number) => Array.from({ length: n }, (_, i) => String(286000000000 + i));
const good = () => ({
  type: 'ITEM_SHOWCASE' as const,
  subject: 'Just in from Alpharetta, Georgia: Pins, patches, and paper',
  message: 'Boards of collector pins and a pile of cloth patches.',
  audienceCodes: ['ALL_SUBSCRIBERS'],
  itemIds: ids(8),
  scheduleAt: new Date('2026-12-22T16:00:00Z'),
});

test('a sound draft has no problems', () => {
  assert.deepEqual(draftProblems(good(), { now: NOW }), []);
});

test('length limits are eBay\'s: 70 and 1000', () => {
  const p = draftProblems({ ...good(), subject: 'x'.repeat(71), message: 'y'.repeat(1001) }, { now: NOW });
  assert.deepEqual(p.map((x) => x.field), ['subject', 'message']);
});

test('website, email and phone are caught; ordinary text is not', () => {
  assert.deepEqual(forbiddenIn('Visit foundinalabama.com today'), ['a website address']);
  assert.deepEqual(forbiddenIn('see www.example.org/x'), ['a website address']);
  assert.deepEqual(forbiddenIn('write todd@example.com'), ['a website address', 'an email address']);
  assert.deepEqual(forbiddenIn('call 256-555-0143'), ['a phone number']);
  assert.deepEqual(forbiddenIn('A 1949 map. Co. Fair program, U.S. Route 280, item 286123456789.'), []);
  assert.deepEqual(forbiddenIn(WELCOME_COPY.message + WELCOME_COPY.subject), []);
});

test('HTML is refused for now', () => {
  const p = draftProblems({ ...good(), message: 'Hello <b>there</b>' }, { now: NOW });
  assert.equal(p.length, 1);
  assert.equal(p[0].field, 'message');
});

test('item count, duplicates and bad numbers', () => {
  assert.match(draftProblems({ ...good(), itemIds: ids(3) }, { now: NOW })[0].text, /at least 4/);
  assert.match(draftProblems({ ...good(), itemIds: ids(11) }, { now: NOW })[0].text, /at most 10/);
  assert.deepEqual(draftProblems({ ...good(), itemIds: ids(10) }, { now: NOW }), []);
  assert.match(draftProblems({ ...good(), itemIds: [...ids(5), ids(5)[0]] }, { now: NOW })[0].text, /twice/);
  assert.match(draftProblems({ ...good(), itemIds: [...ids(4), 'abc'] }, { now: NOW })[0].text, /item number/);
});

test('older stock may not ride under wording that says new', () => {
  const p = draftProblems(good(), { now: NOW, olderItemCount: 2, olderTitles: ['2003 Alabama Vanity Motorcycle License Plate', 'Lot of 7 Alabama Motorcycle License Plates'] });
  assert.equal(p.length, 1);
  assert.match(p[0].text, /says "Just in", but 2 chosen items were first listed more than 30 days ago/);
  assert.match(p[0].text, /2003 Alabama Vanity Motorcycle License Plate/);
  assert.match(p[0].text, /untick them/);
  assert.match(draftProblems(good(), { now: NOW, olderItemCount: 1 })[0].text, /one chosen item was .* untick it/);
  assert.deepEqual(draftProblems({ ...good(), subject: 'From the vault: Alpharetta pins' }, { now: NOW, olderItemCount: 2 }), []);
});

test('must be scheduled at least a day ahead; never unscheduled', () => {
  assert.match(draftProblems({ ...good(), scheduleAt: null }, { now: NOW })[0].text, /send time/);
  assert.match(draftProblems({ ...good(), scheduleAt: new Date('2026-12-20T20:00:00Z') }, { now: NOW })[0].text, /24 hours/);
  assert.throws(() => campaignPayload({ ...good(), scheduleAt: null }, NOW), /no future send time/);
  assert.throws(() => campaignPayload({ ...good(), scheduleAt: new Date('2026-12-19T00:00:00Z') }, NOW), /no future send time/);
});

test('haul payload is manual with the chosen items and a whole-second time', () => {
  const p = campaignPayload(good(), NOW);
  assert.equal(p.emailCampaignType, 'ITEM_SHOWCASE');
  assert.equal(p.itemSelectMode, 'MANUAL');
  assert.deepEqual(p.itemIds, ids(8));
  assert.equal(p.scheduleDate, '2026-12-22T16:00:00Z');
  assert.equal('sort' in p, false);
});

test('welcome payload is automatic, from a store category, never newly-listed', () => {
  const d = { ...good(), type: 'WELCOME' as const, itemIds: [], categoryId: '123', audienceCodes: ['NEW_SUBSCRIBERS'] };
  assert.deepEqual(draftProblems(d, { now: NOW }), []);
  const p = campaignPayload(d, NOW);
  assert.equal(p.itemSelectMode, 'AUTO');
  assert.equal(p.categoryType, 'STORE');
  assert.equal(p.categoryId, '123');
  assert.equal(p.sort, 'HIGHEST_PRICED');
  assert.equal('itemIds' in p, false);
  assert.match(draftProblems({ ...d, categoryId: null }, { now: NOW })[0].text, /store category/);
});

test('14-day spacing looks only at scheduled, non-welcome newsletters', () => {
  const at = new Date('2026-12-22T16:00:00Z');
  const o = (type: string, status: string, day: string) => ({ type, status, scheduleAt: new Date(day) });
  assert.equal(tooCloseTo(at, [o('ITEM_SHOWCASE', 'scheduled', '2027-01-05T16:00:00Z')]), null);
  assert.ok(tooCloseTo(at, [o('ITEM_SHOWCASE', 'scheduled', '2027-01-04T16:00:00Z')]));
  assert.ok(tooCloseTo(at, [o('SALE_EVENT', 'scheduled', '2026-12-10T16:00:00Z')]));
  assert.equal(tooCloseTo(at, [o('ITEM_SHOWCASE', 'cancelled', '2026-12-23T16:00:00Z'), o('WELCOME', 'scheduled', '2026-12-23T16:00:00Z'), o('ITEM_SHOWCASE', 'draft', '2026-12-23T16:00:00Z')]), null);
});

test('default send time is two days out, mid-morning Central', () => {
  assert.equal(defaultScheduleAt(NOW).toISOString(), '2026-12-22T16:00:00.000Z');
  assert.equal(defaultScheduleAt(new Date('2026-07-01T12:00:00Z')).toISOString(), '2026-07-03T15:00:00.000Z');
  assert.equal(ebayTime(new Date('2026-12-22T16:00:00.123Z')), '2026-12-22T16:00:00Z');
});

test('haul copy comes from the post and passes its own checks', () => {
  const c = composeHaulCopy({
    title: 'Pins, patches, and paper from Alpharetta',
    location: 'Alpharetta, Georgia',
    excerpt: 'From an estate sale in Alpharetta, Georgia: boards of collector pins, a pile of cloth patches, steam train photographs, two books, and a bin of greeting cards.',
    justInCount: 446,
  });
  assert.ok(c.subject.length <= 70, c.subject);
  assert.equal(c.subject, 'Just in: Pins, patches, and paper from Alpharetta');
  const t = composeHaulCopy({ title: 'Paper and patches from a Talladega sale', location: 'Talladega, Alabama', excerpt: 'x', justInCount: 3 });
  assert.equal(t.subject, 'Just in: Paper and patches from a Talladega sale');
  const far = composeHaulCopy({ title: 'A veteran\'s paperwork', location: 'Anniston, Alabama', excerpt: 'x', justInCount: 3 });
  assert.equal(far.subject, 'Just in from Anniston, Alabama: A veteran\'s paperwork');
  assert.match(c.message, /446 pieces/);
  assert.deepEqual(draftProblems({ ...good(), ...c }, { now: NOW }), []);
  const long = composeHaulCopy({ title: 'T', location: null, excerpt: 'word '.repeat(400), justInCount: 5 });
  assert.ok(long.message.length <= 1000);
});
