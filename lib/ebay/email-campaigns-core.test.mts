import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignListQueries, reportWindow, firstArray, ebayErrorText, reportQueries } from './email-campaigns-core.ts';

test('campaign list tries the documented spelling first and always names the type', () => {
  const qs = campaignListQueries('ITEM_SHOWCASE');
  assert.equal(qs[0], 'q=campaignType:ITEM_SHOWCASE&limit=50&offset=0');
  assert.equal(new Set(qs).size, qs.length);
  for (const q of qs) assert.match(decodeURIComponent(q), /campaignType:ITEM_SHOWCASE/);
});

test('report window keeps milliseconds, as in eBay\'s example, and spans the asked days', () => {
  const w = reportWindow(90, new Date('2026-12-19T15:30:19.921Z'));
  assert.equal(w.endDate, '2026-12-19T15:30:19.921Z');
  assert.equal(w.startDate, '2026-09-20T15:30:19.921Z');
});

test('ebayErrorText gives eBay\'s own id and words, or nothing', () => {
  assert.equal(ebayErrorText({ errors: [{ errorId: 35303, message: 'The query string q is malformed.' }] }), '35303: The query string q is malformed.');
  assert.equal(ebayErrorText({ errors: [{ errorId: 1, message: 'short', longMessage: 'long' }, { message: 'b' }] }), '1: long · b');
  assert.equal(ebayErrorText('<html>'), '');
});

test('firstArray finds the list under either name and tolerates junk', () => {
  assert.deepEqual(firstArray({ campaigns: [{ emailCampaignId: 'a' }] }, ['campaigns', 'emailCampaigns']), [{ emailCampaignId: 'a' }]);
  assert.deepEqual(firstArray({ emailCampaigns: [] }, ['campaigns', 'emailCampaigns']), []);
  assert.deepEqual(firstArray('oops', ['campaigns']), []);
  assert.deepEqual(firstArray(null, ['campaigns']), []);
});

test('report queries: every window starts before it ends and the first is unencoded', () => {
  const qs = reportQueries(90, new Date('2026-12-20T02:00:10.123Z'));
  assert.equal(qs[0], 'startDate=2026-09-21T02:00:10.123Z&endDate=2026-12-20T02:00:10.123Z');
  assert.equal(qs[1], 'startDate=2026-09-21T00:00:00.000Z&endDate=2026-12-20T00:00:00.000Z');
  assert.equal(new Set(qs).size, qs.length);
  for (const q of qs) {
    const p = new URLSearchParams(q);
    assert.ok(new Date(p.get('startDate')!) < new Date(p.get('endDate')!));
    assert.ok(new Date(p.get('endDate')!) <= new Date('2026-12-20T02:00:10.123Z'));
  }
});
