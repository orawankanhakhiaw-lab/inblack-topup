import {test} from 'node:test';
import assert from 'node:assert/strict';
import {backoffMs,classify} from './policy.js';
test('timeout after success: no second POST',()=>assert.equal(classify({attempts:1,successes:1},0),'SUCCEEDED'));
test('new provider-confirmed failure is the only safe retry evidence',()=>{
 assert.equal(classify({attempts:2,successes:0},1),'DEFINITIVE_FAILURE');
 assert.equal(classify({attempts:1,successes:0},1),'UNCERTAIN');
 assert.equal(classify({attempts:0,successes:0},0),'UNCERTAIN');
 assert.equal(classify(null,0),'UNCERTAIN');
});
test('multiple provider successes is an invariant breach, never retry',()=>assert.equal(classify({attempts:2,successes:2},0),'UNCERTAIN'));
test('bounded exponential backoff with jitter',()=>{
 assert.equal(backoffMs(1,0),1000);assert.equal(backoffMs(2,0),2000);assert.equal(backoffMs(5,.5),16250);assert.equal(backoffMs(99,0),16000);
});
