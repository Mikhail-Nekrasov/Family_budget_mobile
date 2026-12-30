import assert from 'node:assert/strict';
import test from 'node:test';
import { chartBands } from '../src/utils/chart-bands.ts';

test('compact rings preserve every angular interval including wraparound', () => {
  for (const colors of [[null], [null, 'red', 'red', 'blue', null]]) {
    let total = 0;
    const ranges = Array.from({ length: 400 }, (_, i) => {
      const start = total;
      const amountMinor = i % 7 + 1;
      total += amountMinor;
      return { start, end: total, segment: { amountMinor, color: colors[i % colors.length] } };
    });
    const bands = chartBands(ranges, total, total);
    assert.equal(bands.length, new Set(colors).size);
    for (const band of bands) {
      if (band.dash) assert.equal(band.dash.reduce((a,b) => a+b), total);
    }
    for (const range of ranges) {
      for (const x of [range.start + 0.1, range.end - 0.1]) {
        const painted = bands.filter(({ dash, offset }) => {
          if (!dash) return true;
          let pos = (x + offset + total) % total;
          return dash.findIndex(length => (pos -= length) < 0) % 2 === 0;
        });
        assert.deepEqual(painted.map(b => b.color), [range.segment.color]);
      }
    }
    assert.equal(chartBands(ranges.slice(0, 3), total, total), null);
    ranges[0].segment.amountMinor = -1;
    assert.equal(chartBands(ranges, total, total), null);
  }
});

test('selected slice leaves its exact gap in the dimmed background', () => {
  const ranges = Array.from({ length: 400 }, (_, i) => ({
    start: i, end: i + 1, segment: { amountMinor: 1, color: null },
  }));
  for (const index of [0, 172, 399]) {
    const [band] = chartBands(ranges.filter((_, i) => i !== index), 400, 400);
    assert.ok(band.dash);
    for (let i = 0; i < 400; i++) {
      let x = (i + 0.5 + band.offset + 400) % 400;
      assert.equal(band.dash.findIndex(length => (x -= length) < 0) % 2 === 0, i !== index);
    }
  }
});
