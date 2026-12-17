// Run with: node --test 'extension/tests/*.test.js'
const test = require('node:test');
const assert = require('node:assert/strict');
const { diffHandles, parseCount, coverage, pushSnapshot, toCsv } = require('../lib/followdiff.js');

test('diffHandles finds who left and who arrived', () => {
  const r = diffHandles(['alice', 'bob', 'carol'], ['bob', 'carol', 'dave']);
  assert.deepEqual(r.unfollowed, ['alice']);
  assert.deepEqual(r.followed, ['dave']);
});

test('diffHandles ignores case, @ and blanks', () => {
  const r = diffHandles(['@Alice', 'BOB', ''], ['alice', '@bob']);
  assert.deepEqual(r, { unfollowed: [], followed: [] });
});

test('diffHandles with no previous snapshot marks everyone as new', () => {
  assert.deepEqual(diffHandles([], ['a', 'b']).followed, ['a', 'b']);
  assert.deepEqual(diffHandles(undefined, ['a']).unfollowed, []);
});

test('parseCount reads plain, grouped and abbreviated counts', () => {
  assert.equal(parseCount('1,234 Followers'), 1234);
  assert.equal(parseCount('987 Followers'), 987);
  assert.equal(parseCount('12.5K Followers'), 12500);
  assert.equal(parseCount('3M'), 3000000);
  assert.equal(parseCount('1 234'), 1234);
  assert.equal(parseCount('Followers'), null);
});

test('coverage trusts a scan that saw the whole list', () => {
  assert.equal(coverage({ seen: 498, saved: 500, profileCount: 505 }).ok, true);
});

test('coverage rejects a scan that stopped early', () => {
  const r = coverage({ seen: 120, saved: 500 });
  assert.equal(r.ok, false);
  assert.match(r.reason, /120 of 500/);
});

test('coverage rejects a scan far below the profile count', () => {
  assert.equal(coverage({ seen: 300, saved: 0, profileCount: 1000 }).ok, false);
});

test('coverage allows a first scan with nothing saved', () => {
  assert.equal(coverage({ seen: 40, saved: 0 }).ok, true);
});

test('pushSnapshot keeps only the newest entries', () => {
  let list = [];
  for (let i = 0; i < 12; i++) list = pushSnapshot(list, { at: i }, 10);
  assert.equal(list.length, 10);
  assert.equal(list[0].at, 2);
  assert.equal(list[9].at, 11);
});

test('toCsv quotes commas, quotes and new lines', () => {
  const out = toCsv(['handle', 'name'], [{ handle: 'a', name: 'Doe, "J"' }, { handle: 'b', name: 'x\ny' }]);
  assert.equal(out, '\ufeffhandle,name\r\na,"Doe, ""J"""\r\nb,"x\ny"\r\n');
});
