import assert from 'node:assert/strict';
import test from 'node:test';
import { liveLinks, summarizeInbox } from '../src/services/group-inbox.ts';

const row = (id, applicant, expires = 200) => ({ groupId: id, link: { id, applicant, expires } });

test('Count two invitations and three pending requests, excluding unused links', () => {
  const links = [row(1, null), row(2, 19), row(3, 26), row(4, 19)];
  const invitations = [{ id: 2 }, { id: 3 }];
  const result = summarizeInbox({ links, invitations });
  assert.equal(result.inboxCount, 5);
  assert.deepEqual(result.requests, links.slice(1));
  assert.equal(summarizeInbox({ links, invitations: [] }).inboxCount, 3);
  assert.equal(summarizeInbox({ links: links.slice(0, 1), invitations: [] }).inboxCount, 0);
});

test('Expiry removes both pending and unused links without changing the prior snapshot', () => {
  const links = [row(1, 10, 99), row(2, null, 100), row(3, 20, 101)];
  assert.deepEqual(liveLinks(links, 100), [links[2]]);
  assert.equal(links.length, 3);
});
