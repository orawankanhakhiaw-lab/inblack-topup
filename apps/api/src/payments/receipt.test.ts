import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Pool} from 'pg';
import {receiptText,validReceiptAddress,sendReceiptOne,type ReceiptOrder} from './receipt.js';

const order:ReceiptOrder={id:'ORD-test',email:'receipt@example.test',payment_method:'CREDIT_CARD',subtotal_satang:69800,discount_satang:5000,net_satang:64800,fee_satang:2180,total_satang:66980,vat_satang:4382};
const items=[{sku:'DIAMOND-1000',name:'Original name',quantity:2,unit_price_satang:34900}];
test('receipt uses frozen integer satang, VAT included, no UID or email in body',()=>{
 const s=receiptText(order,items);
 for(const v of ['698.00','50.00','648.00','21.80','669.80','43.82','Original name','x 2'])assert.ok(s.includes(v));
 assert.ok(!s.includes(order.email));assert.match(s,/not a tax invoice/);
});
test('receipt rejects multiple or injected addresses',()=>{
 assert.ok(validReceiptAddress('receipt+test@example.test'));
 for(const s of ['x@example.test,y@example.test','x@example.test\r\nBcc:y@example.test','Name <x@example.test>'])assert.ok(!validReceiptAddress(s));
});
function fixture(attempts=1,email=order.email){
 const queries:{sql:string;args?:unknown[]}[]=[];
 const db={query:async(sql:string,args?:unknown[])=>{queries.push({sql,...args&&{args}});return {rows:sql.includes('RETURNING order_id')?[{order_id:order.id,attempts}]:sql.startsWith('SELECT id,email')?[{...order,email}]:sql.startsWith('SELECT sku')?items:[]};}} as unknown as Pool;
 return {db,queries};
}
test('successful mail uses one recipient and stable message ID; marks SENT',async()=>{
 const f=fixture();let count=0;
 await sendReceiptOne(f.db,async m=>{count++;assert.equal(m.to.address,order.email);assert.match(m.messageId,/^<receipt-[a-f0-9]{32}@inblack.test>$/);});
 assert.equal(count,1);assert.match(f.queries[0]!.sql,/SKIP LOCKED/);assert.match(f.queries.at(-1)!.sql,/state='SENT'/);
});
test('SMTP failure schedules retry or dead at eighth attempt; never marks SENT',async()=>{
 for(const n of [1,8]){const f=fixture(n);await sendReceiptOne(f.db,async()=>{throw Error('offline');});assert.match(f.queries.at(-1)!.sql,/attempts>=8 THEN 'DEAD'/);assert.equal(f.queries.at(-1)!.args?.[1],n);}
});
test('invalid recipient is dead-lettered without SMTP',async()=>{
 const f=fixture(1,'a@x.test,b@x.test');await sendReceiptOne(f.db,async()=>assert.fail('must not send'));assert.match(f.queries.at(-1)!.sql,/state='DEAD'/);
});
