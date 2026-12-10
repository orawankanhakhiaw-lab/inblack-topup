import {test} from 'node:test';
import assert from 'node:assert/strict';
import {encodeEvent,parseLastEventId} from './events.js';
import {WakeSignal} from './notifications.js';
test('valid SSE cursor defaults to zero and accepts sequence range',()=>{
 assert.equal(parseLastEventId(undefined),0);assert.equal(parseLastEventId('12'),12);assert.equal(parseLastEventId('2147483647'),2147483647);
});
test('bad SSE cursors cannot skip events via coercion',()=>{
 for(const x of ['','-1','1.2','2e3',' 2','2147483648',['1','2']])assert.throws(()=>parseLastEventId(x),{code:'INVALID_EVENT_CURSOR'});
});
test('SSE event has public fields only, sequence id and terminator',()=>{
 const text=encodeEvent({seq:2,status:'PAID',created_at:new Date('2026-12-10T00:00:00Z')});
 assert.match(text,/^id: 2\nevent: status\ndata: /);
 assert.ok(text.endsWith('\n\n'));
 assert.deepEqual(JSON.parse(text.split('data: ')[1]!),{seq:2,status:'PAID',badge:'IN_QUEUE',created_at:'2026-12-10T00:00:00.000Z'});
});
test('notifications arriving before and during wait wake once without losing future signals',async()=>{
 const signal=new WakeSignal();signal.notify();await signal.wait(10000);
 const waiting=signal.wait(10000);signal.notify();await waiting;
 await signal.wait(1); // timeout works if Pub/Sub message is lost
});
