import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {Writable} from 'node:stream';
import {safeError,serializeError,requestId,registerSecurity,API_SECURITY_HEADERS} from './security.js';
import {registerErrorHandling,errorToProblem} from './problem.js';
test('error serializer excludes PII, SQL detail, credentials and stack',()=>{
 const e=Object.assign(new Error('password secret alice@example.test'),{detail:'game uid SECRET',code:'23505'});
 assert.deepEqual(safeError(e),{kind:'error',code:'23505'});
 assert.deepEqual(safeError('token'),{kind:'error'});
 assert.equal(errorToProblem(Object.assign(new Error('private email'),{statusCode:400}), 'r').detail,'invalid request');
});
test('only valid proxy request IDs can enter logs',()=>{
 assert.equal(requestId({headers:{'x-request-id':'a'.repeat(32)}}),'a'.repeat(32));
 assert.match(requestId({headers:{'x-request-id':'private@example.test'}}),/^[a-f0-9-]{36}$/);
});
test('headers, no-store, safe access and error logs even with malformed input',async()=>{
 let lines='';
 const stream=new Writable({write(chunk,_enc,done){lines+=chunk.toString();done();}});
 const app=Fastify({logger:{level:'info',stream,serializers:{err:serializeError}},disableRequestLogging:true,requestIdHeader:false,genReqId:requestId});
 registerSecurity(app);registerErrorHandling(app);
 app.post('/orders/:id',async()=>{throw Object.assign(new Error('SECRET-CANARY'),{detail:'SECRET-CANARY',code:'23505'});});
 app.post('/check',async()=>({ok:true}));
 try{
  const r=await app.inject({method:'POST',url:'/orders/SECRET-CANARY?email=SECRET-CANARY',headers:{authorization:'Bearer SECRET-CANARY','x-request-id':'SECRET-CANARY','idempotency-key':'SECRET-CANARY'},payload:{email:'SECRET-CANARY'}});
  assert.equal(r.statusCode,500);
  for(const [key,value] of Object.entries(API_SECURITY_HEADERS))assert.equal(r.headers[key.toLowerCase()],value);
  assert.equal(r.headers['cache-control'],'no-store');
  const bad=await app.inject({method:'POST',url:'/check',headers:{'content-type':'application/json'},payload:'{"value":SECRET-CANARY}'});
  assert.equal(bad.statusCode,400);
  assert.ok(!bad.body.includes('SECRET-CANARY'));
  assert.ok(!lines.includes('SECRET-CANARY'),lines);
  assert.ok(lines.includes('/orders/:id')&&lines.includes('23505'));
 }finally{await app.close();}
});
