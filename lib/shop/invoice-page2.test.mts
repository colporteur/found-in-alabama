import test from 'node:test';
import assert from 'node:assert/strict';
import { withDescendants, choosePicks } from './invoice-page2-core.ts';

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
