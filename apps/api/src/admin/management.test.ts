import test from 'node:test';
import assert from 'node:assert/strict';
import {validateManagement} from './management.js';
const product={target:'FLASH-SKIN-01',version:1,reason:'restock',values:{name:'Flash',price_satang:9900,stock_delta:3,active:true}};
test('stock delta, integer price, reason, and strict fields',()=>{
 assert.equal(validateManagement('products',product).values.stock_delta,3);
 for(const patch of [{stock:50},{stock_delta:0.5},{price_satang:-1},{active:'true'},{per_email_limit:4}])assert.throws(()=>validateManagement('products',{...product,values:{...product.values,...patch}}));
 assert.throws(()=>validateManagement('products',{...product,reason:' '}));
});
test('voucher shapes and reservation policy immutable after creation',()=>{
 const b={target:'SAVE10',version:1,reason:'promotion',values:{kind:'percent',percent:10,cap_satang:3000,amount_satang:null,min_subtotal_satang:0,active:true}};
 assert.equal(validateManagement('vouchers',b).values.percent,10);
 assert.throws(()=>validateManagement('vouchers',{...b,values:{...b.values,amount_satang:10}}));
 assert.throws(()=>validateManagement('vouchers',{...b,values:{...b.values,max_uses:3}}));
});
test('admin password length and role, no password hash input',()=>{
 const b={target:'new@example.test',version:0,reason:'create',values:{role:'support',active:true,password:'Long-password-123'}};
 assert.equal(validateManagement('admins',b).target,'new@example.test');
 for(const patch of [{role:'root'},{password:'short'},{password:'ก'.repeat(25)},{password_hash:'x'}])assert.throws(()=>validateManagement('admins',{...b,values:{...b.values,...patch}}));
});
