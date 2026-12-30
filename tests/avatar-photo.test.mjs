import test from 'node:test';
import assert from 'node:assert/strict';
import { cropFrame, photoDecision, planPhotos, previewPhotos } from '../src/utils/avatar-photo.ts';

test('queued replacement and removal overlay only the owner without changing cached versions', () => {
  const base = { u1: { version: 'a', image: 'first' }, u2: { version: 'b', image: 'other' } };
  const last = { version: 'a', image: 'last' };
  const preview = previewPhotos(base, 'u1', last);
  assert.equal(preview.u1.image, 'last');
  assert.equal(preview.u2, base.u2);
  assert.equal(base.u1.image, 'first');
  assert.deepEqual(previewPhotos(base, 'u1', { version: 'a', image: '' }), { u2: base.u2 });
  assert.equal(previewPhotos(base, 'u1'), base);
});

test('avatar retries are idempotent and concurrent changes require a decision', () => {
  const edit = { version: 'a', image: 'new' };
  const remove = { version: 'a', image: '' };
  assert.equal(photoDecision(edit, { version: 'a', image: 'old' }), 'send');
  assert.equal(photoDecision(edit, { version: 'b', image: 'new' }), 'done');
  assert.equal(photoDecision(edit, { version: 'b', image: 'other' }), 'conflict');
  assert.equal(photoDecision(edit), 'conflict');
  assert.equal(photoDecision({ ...edit, version: 'none' }), 'send');
  assert.equal(photoDecision(remove), 'done');
  assert.equal(photoDecision(remove, { version: 'b', image: 'other' }), 'conflict');
  assert.equal(photoDecision(remove, { version: 'a', image: 'old' }), 'send');
});

test('round preview and exported square agree, including extreme pans and zoom', () => {
  for (const [w, h] of [[4000, 3000], [3024, 4032], [319, 319], [321, 99]]) {
    for (const zoom of [0.2, 1, 2.45, 9]) {
      for (const x of [-5000, 0, 900]) {
        const { crop, style } = cropFrame(w, h, 301, { zoom, x, y: -x });
        assert.equal(crop.width, crop.height);
        assert.ok(crop.originX >= 0 && crop.originX + crop.width <= w);
        assert.ok(crop.originY >= 0 && crop.originY + crop.height <= h);
        assert.ok(Math.abs(style.left + crop.originX * style.width / w) < 1e-6);
        assert.ok(Math.abs(style.top + crop.originY * style.height / h) < 1e-6);
        assert.ok(Math.abs(style.width / w * crop.width - 301) < 1e-6);
      }
    }
  }
});

test('photo index drops revoked, replaced and deleted photos and batches duplicate references', () => {
  const item = { version: 'v1', image: 'example' };
  const existing = { u1: item, u2: item, i9: item };
  const plan = planPhotos(existing, { u1: 'v1', u2: 'v2', i7: 'v2' });
  assert.deepEqual(plan.keep, { u1: item });
  assert.deepEqual(plan.missing, ['v2']);
  assert.deepEqual(planPhotos(existing, {}), { keep: {}, missing: [] });
  assert.deepEqual(planPhotos(existing, { u1: 'v1' }).missing, []);
});

test('reopening a link requires fresh validation before revealing the photo', async () => {
  const { createPreviewCache } = await import('../src/services/group-display.ts');
  const cache = createPreviewCache();
  const preview = { expires: 500, invitedByPhoto: 'example', name: 'Group' };
  cache.save('first', preview, 0);
  assert.equal(cache.read('first', 3).name, 'Group');
  assert.equal(cache.read('first', 3).invitedByPhoto, undefined);
  assert.equal(preview.invitedByPhoto, 'example');
});

test('moving an enlarged portrait or landscape keeps the viewport fixed and filled', () => {
  for (const [width, height] of [[1200, 900], [900, 1200]]) {
    for (const edge of [128, 260, 320, 420]) {
      const start = cropFrame(width, height, edge, { zoom: 2, x: 0, y: 0 });
      for (const shift of [-900, -20, 20, 900]) {
        const { style } = cropFrame(width, height, edge, { zoom: 2, x: shift, y: shift });
        assert.equal(style.width, start.style.width);
        assert.equal(style.height, start.style.height);
        assert.ok(style.left <= 0 && style.top <= 0);
        assert.ok(style.width + style.left >= edge - 1e-6);
        assert.ok(style.height + style.top >= edge - 1e-6);
      }
    }
  }
});
