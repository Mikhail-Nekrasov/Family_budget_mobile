import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const budget = new URL('../src/app/(budget)/', import.meta.url);

for (const section of ['accounts', 'categories', 'settings']) {
  test(`Drawer section ${section} has one index route and a valid back anchor`, () => {
    const dir = new URL(section + '/', budget);
    const layout = readFileSync(new URL('_layout.tsx', dir), 'utf8');
    assert.ok(existsSync(new URL('index.tsx', dir)));
    assert.ok(!existsSync(new URL(section + '.tsx', dir)));
    assert.match(layout, /anchor:\s*['"]index['"]/);
    assert.match(layout, /<Stack\.Screen\s+name=['"]index['"]/);
    assert.ok(!layout.includes('name="' + section + '"'));
  });
}
