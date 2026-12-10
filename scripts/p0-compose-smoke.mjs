// Non-destructive smoke test. Sends one synthetic email to local Mailpit only.
import assert from 'node:assert/strict';
import {connect} from 'node:net';
import {createInterface} from 'node:readline';
import {randomUUID} from 'node:crypto';
const base=process.env.P0_TEST_BASE_URL??'http://localhost:8080';
const mail=process.env.P0_TEST_MAILPIT_URL??'http://localhost:8025';
const smtp=Number(process.env.P0_TEST_SMTP_PORT??1025);
for(const url of [base,mail])assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname),'local services only');
assert.ok(Number.isInteger(smtp)&&smtp>0&&smtp<=65535);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function get(path,root=base){
 const r=await fetch(new URL(path,root),{signal:AbortSignal.timeout(10000)});
 assert.equal(r.status,200,path);return r;
}
// Fresh migrations and container startup can take a little while.
const instances=new Set();
const deadline=Date.now()+90000;
while(Date.now()<deadline && instances.size<2){
 try{
  const r=await (await get('/readyz')).json();
  if(r.status==='ready'&&r.checks.postgres===true&&r.checks.redis===true&&['api-1','api-2'].includes(r.instance))instances.add(r.instance);
 }catch{/* not ready yet */}
 if(instances.size<2)await sleep(500);
}
assert.deepEqual([...instances].sort(),['api-1','api-2']);
console.log('PASS both API replicas ready through Nginx');
async function waitFor(path,root=base){
 const until=Date.now()+60000;
 while(Date.now()<until){try{return await get(path,root);}catch{await sleep(500);}}
 throw Error('service not ready: '+root+path);
}
const web=await (await waitFor('/web-healthz')).json();assert.deepEqual(web,{status:'ok',service:'web'});
const products=await (await get('/api/v1/products')).json();
assert.equal(products.items.length,4);
const expected=['DIAMOND-1000','DIAMOND-5000','MONTHLY-PASS','FLASH-SKIN-01'];
assert.deepEqual(products.items.map(x=>x.sku).sort(),expected.sort());
const html=await (await get('/')).text();
for(const sku of expected)assert.ok(html.includes(sku),'missing live product '+sku);
const css=html.match(/href="([^"]+\.css[^"]*)"/)?.[1];assert.ok(css,'missing Next CSS asset');
await get(css);
console.log('PASS Next.js root, health, 4 live DB products and static CSS through Nginx');
for(const path of ['/api/v1/products/diamond-1000','/healthz'])await get(path);
console.log('PASS old API routes still work');
await waitFor('/api/v1/messages',mail);
const subject='InBlack P0.5 smoke '+randomUUID();
const socket=connect({host:'127.0.0.1',port:smtp});
socket.setTimeout(10000,()=>socket.destroy(Error('SMTP timeout')));
const lines=createInterface({input:socket,crlfDelay:Infinity});
const iterator=lines[Symbol.asyncIterator]();
async function reply(code){
 while(true){const {value,done}=await iterator.next();assert.ok(!done,'SMTP closed early');
  assert.equal(value.slice(0,3),String(code),value);if(value[3]===' ')return;
 }
}
async function command(line,code){socket.write(line+'\r\n');await reply(code);}
try{
 await reply(220);await command('EHLO inblack.test',250);
 await command('MAIL FROM:<smoke@inblack.test>',250);
 await command('RCPT TO:<qa@inblack.test>',250);
 await command('DATA',354);
 await command('From: smoke@inblack.test\r\nTo: qa@inblack.test\r\nSubject: '+subject+'\r\n\r\nLocal smoke test only.\r\n.',250);
 await command('QUIT',221);
}finally{lines.close();socket.destroy();}
let found=false;
for(let i=0;i<15;i++){
 const json=await (await get('/api/v1/messages',mail)).json();
 if(json.messages?.some(m=>m.Subject===subject)){found=true;break;}await sleep(400);
}
assert.ok(found,'test message was not captured by Mailpit inbox');
console.log('PASS local SMTP email captured by Mailpit: '+subject);
console.log('ALL COMPOSE SMOKE CHECKS PASSED');
