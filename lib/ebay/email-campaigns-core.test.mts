import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignListQueries, reportWindow, firstArray } from './email-campaigns-core.ts';

test('campaign list tries the plain spelling first and always names the type', () => {
  const qs = campaignListQueries('ITEM_SHOWCASE');
  assert.equal(qs[0], 'q=campaignType:ITEM_SHOWCASE&limit=50');
  assert.equal(qs.length, 3);
  for (const q of qs) assert.match(decodeURIComponent(q), /campaignType:\{?ITEM_SHOWCASE\}?/);
});

test('report window is whole-second UTC and spans the asked days', () => {
  const w = reportWindow(90, new Date('2026-12-19T15:30:19.921Z'));
  assert.equal(w.endDate, '2026-12-19T15:30:19Z');
  assert.equal(w.startDate, '2026-09-20T15:30:19Z');
});

test('firstArray finds the list under either name and tolerates junk', () => {
  assert.deepEqual(firstArray({ campaigns: [{ emailCampaignId: 'a' }] }, ['campaigns', 'emailCampaigns']), [{ emailCampaignId: 'a' }]);
  assert.deepEqual(firstArray({ emailCampaigns: [] }, ['campaigns', 'emailCampaigns']), []);
  assert.deepEqual(firstArray('oops', ['campaigns']), []);
  assert.deepEqual(firstArray(null, ['campaigns']), []);
});
