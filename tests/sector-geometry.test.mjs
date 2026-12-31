import test from 'node:test';
import assert from 'node:assert/strict';
import { markerFraction, orderSectors, sectorBorder, sectorHit } from '../src/utils/sector-geometry.ts';

test('sector ordering is stable, includes debt by magnitude and leaves list intact', () => {
  const values = [12, -100, 100, -1];
  const sort = order => orderSectors(values, order, value => value);
  assert.deepEqual(sort('amountAscending'), [-1, 12, -100, 100]);
  assert.deepEqual(sort('amountDescending'), [-100, 100, 12, -1]);
  assert.deepEqual(sort('listOrder'), [12, -100, 100, -1]);
});

const arc = (id, start, fraction) => ({ id, start, fraction, radius: 82, width: 25 });
test('small sectors are reachable from both sides of twelve o’clock', () => {
  const tiny = 12 / 200012;
  const arcs = [arc('first', 0, 1 - tiny), arc('tiny', 1 - tiny, tiny)];
  assert.equal(sectorHit(arcs, 7, -82, 280), 'tiny');
  assert.equal(sectorHit(arcs, -7, -82, 280), 'tiny');
  assert.equal(sectorHit(arcs, 12, -82, 280), 'first');
  assert.ok(markerFraction(82, 280) > tiny);
  assert.equal(sectorHit(arcs, 98, 0, 280), 'first');
  assert.equal(sectorHit(arcs, 0, 0, 280), null);
});

test('overlapping targets cycle by repeated taps, including across the seam', () => {
  const arcs = [arc('a', 0, 0.001), arc('b', 0.001, 0.001), arc('main', 0.002, 0.997), arc('c', 0.999, 0.001)];
  const tap = selected => sectorHit(arcs, 0, -82, 280, selected);
  assert.equal(tap(), 'a');
  assert.equal(tap('a'), 'b');
  assert.equal(tap('b'), 'c');
  assert.equal(tap('c'), 'a');
});

test('negative border has a closed outline and full debt rings have no radial seam', () => {
  assert.match(sectorBorder(0.25, 0.1, 82, 25), / L.* A.* Z$/);
  assert.equal(sectorBorder(0, 1, 82, 25).includes(' L'), false);
});
