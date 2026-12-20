import test from 'node:test';
import assert from 'node:assert/strict';
import { withDescendants, choosePicks, typicalPrice, nearPrice, venuePitch } from './invoice-page2-core.ts';

test('withDescendants walks the whole shelf and survives a loop', () => {
  const cats = [
    { categoryId: 'post', parentCategoryId: null },
    { categoryId: 'al', parentCategoryId: 'post' },
    { categoryId: 'rppc', parentCategoryId: 'post' },
    { categoryId: 'annis', parentCategoryId: 'al' },
    { categoryId: 'books', parentCategoryId: null },
  ];
  assert.deepEqual(withDescendants(cats, 'post').sort(), ['al', 'annis', 'post', 'rppc']);
  assert.deepEqual(withDescendants(cats, 'books'), ['books']);
  const loop = [{ categoryId: 'a', parentCategoryId: 'b' }, { categoryId: 'b', parentCategoryId: 'a' }];
  assert.deepEqual(withDescendants(loop, 'a').sort(), ['a', 'b']);
});

test('choosePicks skips what was bought and near-copies, and tidies titles', () => {
  const c = (title: string, price = '9.87') => ({ title, price, img: null });
  const picks = choosePicks(
    [
      c('2 WWII Photos Camp Livingston LA Aug 1945 Co B 126th Bn'),
      c('2 WWII Photos Camp Livingston LA Aug 1945 Co B 126th Bn 32nd'),
      c('Vtg Anniston Alabama Postcard Noble St &amp; 10th'),
      c('RPPC Howard School Class Picture'),
      c('1975 Schwinn Owner&apos;s Manual'),
      c('Ohio Registered Chauffeur Badge'),
    ],
    ['RPPC Howard School Class Picture'],
    4
  );
  assert.deepEqual(picks.map((p) => p.title), [
    '2 WWII Photos Camp Livingston LA Aug 1945 Co B 126th Bn',
    'Vtg Anniston Alabama Postcard Noble St & 10th',
    "1975 Schwinn Owner's Manual",
    'Ohio Registered Chauffeur Badge',
  ]);
  assert.deepEqual(choosePicks([], ['x'], 4), []);
});

test('typicalPrice is the middle unit price, ignoring blanks', () => {
  assert.equal(typicalPrice([9.87, null, 64.28, 12.5]), 12.5);
  assert.equal(typicalPrice([10, 20]), 15);
  assert.equal(typicalPrice([null, undefined, 0]), null);
});

test('nearPrice puts similar prices first, closest first, and keeps ties in order', () => {
  const c = (title: string, price: string | null) => ({ title, price, img: null });
  const cands = [c('a', '232.87'), c('b', '12.00'), c('c', '9.50'), c('d', '4.00'), c('e', null), c('f', '19.99'), c('g', '9.50')];
  assert.deepEqual(nearPrice(cands, 10).map((x) => x.title), ['c', 'g', 'b', 'f', 'd', 'a', 'e']);
  assert.deepEqual(nearPrice(cands, null).map((x) => x.title), ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
});

test('venuePitch: every marketplace has its own ask; own sites have none', () => {
  const store = 'https://www.ebay.com/str/example';
  assert.equal(venuePitch('ebay', store)?.url, store);
  for (const v of ['ebay', 'depop', 'poshmark', 'mercari', 'whatnot', 'hip']) {
    const p = venuePitch(v, store)!;
    assert.ok(p, v);
    assert.ok(p.head.includes(p.name), `${v}: the heading names the marketplace`);
    assert.ok(p.place.includes(p.name), `${v}: "find these in" names the marketplace`);
    assert.ok(p.head.length <= 34, `${v}: heading fits the box`);
    if (v !== 'ebay') assert.ok(!/ebay/i.test(p.head + p.how + p.howNoQr + p.why + p.place), `${v}: no eBay wording`);
    if (!p.url) assert.ok(!/scan/i.test(p.howNoQr));
    else assert.ok(/^Scan /.test(p.how) && !/scan/i.test(p.howNoQr));
  }
  for (const v of ['tes', 'fia', 'rnr', 'etsy', '']) assert.equal(venuePitch(v, store), null);
});
