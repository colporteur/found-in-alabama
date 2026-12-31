import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from './shelf-match-core.ts';
import * as ai from './shelf-match-ai.ts';
const { statesIn, readTitle, buildIndex, rankStock, varied, stateOfAddress } = core;

const cats = [
  { categoryId: '1', parentCategoryId: null, name: 'Postcards' },
  { categoryId: '2', parentCategoryId: '1', name: 'US Cities &amp; Landmarks' },
  { categoryId: '3', parentCategoryId: null, name: 'Ohio' },
  { categoryId: '4', parentCategoryId: null, name: 'Christmas' },
  { categoryId: '5', parentCategoryId: null, name: 'LPs' },
  { categoryId: '9', parentCategoryId: null, name: 'Other', catchAll: true },
];
const it = (id: string, title: string, c: string[], price = '8.00', more = {}) => ({ id, title, price, img: null, cats: c, ...more });
const stock = [
  it('1', 'Vintage Columbus Ohio State House Postcard Linen', ['2', '3']),
  it('2', 'Antique Toledo OH Union Depot Postcard 1910', ['2', '3']),
  it('3', 'Vintage Columbus Ohio Olentangy Park Lagoon Postcard', ['2', '3'], '30.00'),
  it('4', 'Vintage Reading Pennsylvania High School Postcard', ['2']),
  it('5', 'Hallmark Keepsake Snowman Ornament 2009', ['4'], '12.00'),
  it('6', 'Hallmark Keepsake Santa Ornament 2010', ['4'], '13.00'),
  it('7', 'Ceramic Angel Christmas Ornament Gold Cord', ['4'], '12.00'),
  it('8', 'The Inspirations Someday Vinyl LP Canaan Records Gospel', ['5'], '14.00'),
  it('9', 'Baptist Hour Choir Vinyl LP Hymns', ['5'], '14.00'),
  it('10', 'Buzza Cardozo Mechanical Card Ferris Wheel', ['9'], '15.00'),
  it('11', 'Jack London Little Blue Book No 30 Haldeman-Julius', ['9'], '9.00'),
  ...Array.from({ length: 60 }, (_, i) => it(`x${i}`, `Filler Gadget Thing${i} Whatsit${i}`, ['9'])),
];
const ix = buildIndex(stock, cats);
const best = (order: core.MatchOrder, opts = {}) => rankStock(order, ix, opts).map((x) => x.item.id);

test('statesIn: names and codes, without the usual traps', () => {
  assert.deepEqual(statesIn('Asbury Park NJ Boardwalk Postcard'), ['NJ']);
  assert.deepEqual(statesIn('Wheeling West Virginia Bridge'), ['WV']);
  assert.deepEqual(statesIn('Virginia City Nevada Burro'), ['NV']);
  assert.deepEqual(statesIn('Capitol Washington D.C. Linen'), ['DC']);
  assert.deepEqual(statesIn('George Washington Portrait'), []);
  assert.deepEqual(statesIn('VideoNow Color 3 Disc Pack Vol NM SpongeBob'), []);
  assert.deepEqual(statesIn('Ole Miss Rebels Colonel Reb Postcard'), []);
  assert.deepEqual(statesIn('Moore Coal Co Receipt'), []);
});

test('readTitle keeps telling words and drops condition words', () => {
  const keys = readTitle('Vintage Hallmark Keepsake Ornament VG 2010').map((c) => c.key);
  assert.ok(keys.includes('phrase:hallmark keepsake'));
  assert.ok(!keys.some((k) => /vintage|vg|2010/.test(k)));
});

test('same town, then same state, before the same kind of thing elsewhere', () => {
  const ids = best({ lines: [{ title: 'Columbus Ohio OH Indianola Park Amusement Postcard 1911', price: 9, cats: ['2', '3'] }] }, { target: 9 });
  assert.deepEqual(ids.slice(0, 2).sort(), ['1', '3']);
  assert.equal(ids[2], '2');
});

test('a named line beats the shelf; an unknown shelf still matches', () => {
  assert.deepEqual(best({ lines: [{ title: 'Hallmark Keepsake Shrek Ornament 2010', price: 12 }] }, { target: 12 }).slice(0, 2).sort(), ['5', '6']);
  assert.deepEqual(best({ lines: [{ title: 'Steve Sanders My Valley Vinyl LP Canaan Records', price: 15 }] }, { target: 15 })[0], '8');
});

test('never what they bought; a chosen shelf and the marketplace limit the list', () => {
  const o = { lines: [{ title: 'Hallmark Keepsake Santa Ornament 2010' }] };
  assert.ok(!best(o).includes('6'));
  assert.ok(best({ ...o, shelf: '5' }).every((id) => ['8', '9'].includes(id)));
  assert.deepEqual(best(o, { allow: (x: { id: string }) => x.id === '7' }), ['7']);
});

test('a phrase of common words works as a lead', () => {
  assert.equal(best({ lines: [{ title: 'Scott Nearing Social Progress' }], leads: ['Little Blue Book'] })[0], '11');
});

test('a clue shared by the order, or bought before, counts for more', () => {
  const clue = (o: core.MatchOrder, k: string) => core.orderClues(o, ix).get(k)!;
  const two = { lines: [{ title: 'Toledo OH Depot Postcard' }, { title: 'Dayton OH Bridge Postcard' }] };
  assert.ok(clue(two, 'place:OH') > clue(two, 'word:toledo'));
  const one = { lines: [{ title: 'Toledo OH Depot Postcard' }] };
  assert.ok(clue({ ...one, history: ['Akron OH Mill Postcard'] }, 'place:OH') > clue(one, 'place:OH'));
  assert.ok(clue({ ...one, buyerState: 'OH' }, 'place:OH') > clue(one, 'place:OH'));
  assert.equal(core.orderClues({ ...one, buyerState: 'TX' }, ix).has('place:TX'), false);
});

test('varied skips near-copies', () => {
  const c = (id: string, title: string, score: number) => ({ item: it(id, title, []), score, why: [] });
  assert.deepEqual(varied([c('a', 'One Two Three Four Five Six A', 9), c('b', 'One Two Three Four Five Six B', 8), c('c', 'Else', 1)], 2).map((x) => x.item.id), ['a', 'c']);
});

test('stateOfAddress', () => {
  assert.equal(stateOfAddress(['Pat Doe', '1 Main St', 'Dayton, OH 45402-1234']), 'OH');
  assert.equal(stateOfAddress(['Pat Doe', '1 Rue X', 'Paris 75001', 'FRANCE']), null);
});

test('AI answers: only numbers on the list, and rubbish is refused', () => {
  const list = stock.slice(0, 5);
  assert.deepEqual(ai.parseChoose('Sure: {"picks":[5,2,2,99,1,3],"sure":true}', list)!.items.map((x) => x.id), ['5', '2', '1', '3']);
  assert.equal(ai.parseChoose('{"picks":[1,2],"sure":true}', list)!.sure, false);
  assert.equal(ai.parseChoose('{"picks":[77]}', list), null);
  assert.equal(ai.parseChoose('no', list), null);
  assert.deepEqual(ai.parseRead('```json\n{"about":"Ohio towns","find":["Columbus Ohio","x",4,"Columbus Ohio"]}\n```'), { about: 'Ohio towns', find: ['Columbus Ohio'] });
  assert.equal(ai.parseRead('{"about":""}'), null);
});
