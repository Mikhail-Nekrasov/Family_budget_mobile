import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const source = readFileSync(new URL('../src/app/+native-intent.tsx', import.meta.url), 'utf8');
const { redirectSystemPath } = await import('data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(source)));
const code = 'x_-' + 'a'.repeat(40);
test('Invitation links route on cold start and while running', () => {
  for (const initial of [true,false]) {
    for (const base of ['https://pandabudget.app/invite','familybudgetmobile://invite','/invite']) {
      assert.equal(redirectSystemPath({initial,path:base+'#'+code}), '/invite?token='+code);
    }
    assert.equal(redirectSystemPath({initial,path:'/groups'}), '/groups');
    assert.equal(redirectSystemPath({initial,path:'/invite#invalid'}), '/invite');
  }
});

import { sendInviteLink } from '../src/services/send-invite-link.ts';
test('One creation, then clipboard, then share with the same link', async () => {
  const url = 'https://pandabudget.app/invite#' + code;
  const calls = [];
  const result = await sendInviteLink(async () => { calls.push('create'); return {url}; },
    async value => { calls.push('copy ' + value); return true; },
    async value => { calls.push('share ' + value); });
  assert.deepEqual(calls, ['create','copy '+url,'share '+url]);
  assert.deepEqual(result, {copied:true,opened:true});
});
test('Share still opens after clipboard failure', async () => {
  const result = await sendInviteLink(async () => ({url:'https://pandabudget.app/invite#'+code}),
    async () => { throw Error('Clipboard unavailable'); }, async () => {});
  assert.deepEqual(result, {copied:false,opened:true});
});
test('Unexpected URLs never reach clipboard or share sheet', async () => {
  let touched = false;
  await assert.rejects(sendInviteLink(async () => ({url:'https://example.org/invite#'+code}),
    async () => touched = true, async () => touched = true));
  assert.equal(touched,false);
});
