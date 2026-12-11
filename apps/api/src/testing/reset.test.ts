import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import type {Pool,PoolClient} from 'pg';
import type {Redis} from 'ioredis';
import {registerErrorHandling} from '../http/problem.js';
import {registerMutationGate,registerTestReset,resetData,withResetGate,RESET_SQL,RESET_PATH} from './reset.js';
function fixture(held=true,fail=''){
 const queries:string[]=[];const releases:boolean[]=[];
 const client={
  query:async(sql:string)=>{queries.push(sql);if(sql===fail)throw Error('forced failure');return {rows:[{ok:held}]};},
  release:(destroy:boolean)=>releases.push(destroy),
 } as unknown as PoolClient;
 const pool={connect:async()=>client} as unknown as Pool;
 const redis={flushdb:async()=>{queries.push('FLUSHDB');return 'OK';}} as Pick<Redis,'flushdb'>;
 return {queries,releases,client,pool,redis};
}
test('development does not register reset; browser reset in test is denied without touching DB',async()=>{
 for(const env of ['development','test']){
  const f=fixture(),app=Fastify();registerErrorHandling(app);
  registerTestReset(app,env,f.pool,f.redis,async()=> 'seed');
  const r=await app.inject({method:'POST',url:RESET_PATH,headers:{origin:'https://other.example'}});
  assert.equal(r.statusCode,env==='test'?403:404);assert.deepEqual(f.queries,[]);await app.close();
 }
});
test('reset only listed tables, seed and Redis flush in order, release exclusive lock',async()=>{
 const f=fixture(),app=Fastify();registerErrorHandling(app);
 registerMutationGate(app,f.pool);registerTestReset(app,'test',f.pool,f.redis,async()=> 'seed');
 const r=await app.inject({method:'POST',url:RESET_PATH});
 assert.equal(r.statusCode,200);assert.deepEqual(r.json(),{status:'reset',seeded:true});
 assert.deepEqual(f.queries,['SELECT pg_try_advisory_lock(184062901, 1) AS ok','BEGIN',"SET LOCAL lock_timeout = '5s'",RESET_SQL,'seed','FLUSHDB','COMMIT','SELECT pg_advisory_unlock(184062901, 1) AS ok']);
 assert.deepEqual(f.releases,[false]);assert.doesNotMatch(RESET_SQL,/CASCADE|schema_migrations/);await app.close();
});
test('failed seed rolls SQL back and never clears Redis',async()=>{
 const f=fixture(true,'seed');await assert.rejects(resetData(f.client,f.redis,'seed'));
 assert.equal(f.queries.at(-1),'ROLLBACK');assert.ok(!f.queries.includes('FLUSHDB'));
});
test('Redis failure rolls SQL back',async()=>{
 const f=fixture();const redis={flushdb:async()=>{throw Error('Redis offline');}} as Pick<Redis,'flushdb'>;
 await assert.rejects(resetData(f.client,redis,'seed'));assert.equal(f.queries.at(-1),'ROLLBACK');
});
test('busy gate never executes work and releases connection',async()=>{
 const f=fixture(false);
 assert.equal(await withResetGate(f.pool,true,()=>false,async()=>{throw Error('must not run');}),false);
 assert.deepEqual(f.releases,[false]);assert.equal(f.queries.length,1);
});
test('shared gate wraps mutating API handler but not read or reset; busy returns 503',async()=>{
 const f=fixture(false),app=Fastify();registerErrorHandling(app);registerMutationGate(app,f.pool);
 app.post('/write',async()=>{throw Error('must not run');});app.get('/read',async()=>({ok:true}));
 assert.equal((await app.inject({method:'POST',url:'/write'})).statusCode,503);
 assert.equal((await app.inject({method:'GET',url:'/read'})).statusCode,200);
 assert.deepEqual(f.queries,['SELECT pg_try_advisory_lock_shared(184062901, 1) AS ok']);await app.close();
});
test('handler failure unlocks shared gate before connection reuse',async()=>{
 const f=fixture();await assert.rejects(withResetGate(f.pool,false,()=>undefined,async()=>{throw Error('boom');}));
 assert.equal(f.queries.at(-1),'SELECT pg_advisory_unlock_shared(184062901, 1) AS ok');assert.deepEqual(f.releases,[false]);
});
