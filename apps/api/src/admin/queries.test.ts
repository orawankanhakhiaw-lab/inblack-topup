import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseFilters} from './queries.js';
test('admin filters accept bounded page size and calendar dates',()=>{
 assert.equal(parseFilters({limit:'100',from:'2026-02-28',to:'2026-03-01'}).limit,100);
 for(const f of [{limit:'0'},{limit:'101'},{limit:'1e1'},{from:'2026-02-30'},{from:'2026-03-02',to:'2026-03-01'},{status:'INVALID'},{cursor:'***'}])assert.throws(()=>parseFilters(f));
});
test('cursor binds filters and preserves microsecond timestamp',()=>{
 const f={status:'EXPIRED',q:'ORD-2587965432159-229'},p=parseFilters(f);
 const cursor=Buffer.from(JSON.stringify({at:'2026-12-11T00:00:00.123456Z',id:'ORD-2587965432159-229',scope:p.scope})).toString('base64url');
 assert.equal(parseFilters({...f,cursor}).cursor?.at,'2026-12-11T00:00:00.123456Z');
 assert.throws(()=>parseFilters({...f,status:'FAILED',cursor}));
});
