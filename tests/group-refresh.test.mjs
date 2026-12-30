import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const mocks = {
  '@/database/budget-mutation': 'export function publishBudgetMutation(){}',
  '@/api/api-group-summary': `
    import {ApiError} from '@/api/api-error';
    export async function listGroupSources(){ return Array.from({length:20},(_,i)=>({group:{id:i+1,mode:'ACTIVE'}})); }
    export async function getGroupSnapshot(id) {
      await globalThis.testRefresh.wait(id);
      if(id===4) throw new ApiError(403);
      const account={id, accountId:id, active:true, accountSyncId:String(id)};
      return {id, accounts:[account], shares:[{account}]};
    }`,
  '@/api/api-error': 'export class ApiError extends Error {constructor(status){ super(); this.status=status; }}',
  '@/api/api-groups': `
    export const listGroupInvitations=async()=>[],getGroupSubscriptionAccess=async()=>({});
    export async function getMyOperationPermissions(id){globalThis.testRefresh.rights.push(id);return {id};}`,
  '@/api/api-shared-entries': 'export const listSharedEntryCategories=async()=>[];',
  '@/services/shared-account-display': `
    export async function importLocalSharedAccountDisplay(_, groups){
      globalThis.testRefresh.order=groups.map(g=>g.groupId);
      return new Map();
    }`,
};
registerHooks({
  resolve(name, context, next) {
    if (Object.hasOwn(mocks, name)) return { shortCircuit:true, url:'data:text/javascript,' + encodeURIComponent(mocks[name]) };
    return next(name, context);
  },
});
const { syncGroupCache } = await import('../src/services/group-snapshot-cache.ts');

test('refresh limits parallel groups, keeps order, drops denied snapshots and shares permission calls', async t => {
  let active=0, peak=0;
  let cache={ groups:[{source:{group:{id:4}},snapshot:{id:4}}] };
  globalThis.testRefresh={
    rights:[],
    async wait(id) {
      peak=Math.max(peak,++active);
      await new Promise(resolve=>setTimeout(resolve,id===1 ? 10 : 1));
      active--;
    },
  };
  t.after(()=>{ delete globalThis.testRefresh; });
  await syncGroupCache({
    getFirstAsync:async()=>({payload:JSON.stringify(cache)}),
    runAsync:async(_,payload)=>{cache=JSON.parse(payload);return {changes:1};},
  }, '1', {});
  const expected=Array.from({length:20},(_,i)=>i+1).filter(id=>id!==4);
  assert.equal(peak,3);
  assert.deepEqual(cache.groups.map(g=>g.snapshot.id),expected);
  assert.deepEqual(globalThis.testRefresh.order,expected);
  assert.deepEqual(globalThis.testRefresh.rights.sort((a,b)=>a-b),expected);
});
