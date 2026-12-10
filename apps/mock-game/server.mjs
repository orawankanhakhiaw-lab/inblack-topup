// Non-idempotent provider simulator: repeated POSTs with the same reference really top up again.
// Every attempt (including timeout failure) is committed BEFORE delaying the HTTP response.
import {createServer} from 'node:http';
import pg from 'pg';
if(!['development','test'].includes(process.env.APP_ENV??'development'))throw Error('Mock provider is not for production');
process.on('uncaughtException',()=>{console.error('mock provider fatal error');process.exit(1);});
process.on('unhandledRejection',()=>{console.error('mock provider fatal rejection');process.exit(1);});
const db=new pg.Pool({connectionString:process.env.DATABASE_URL,max:10});
db.on('error',()=>console.error('mock-game database error'));
const rate=name=>{const n=Number(process.env[name]??0);if(!Number.isFinite(n)||n<0||n>1)throw Error(name+' must be between 0 and 1');return n;};
const fail=rate('FAIL_RATE'),timeout=rate('TIMEOUT_RATE'),successTimeout=rate('SUCCESS_BUT_TIMEOUT_RATE');
if(fail+timeout+successTimeout>1)throw Error('game failure rates must sum to <= 1');
const latency=Number(process.env.LATENCY_MS??0);
if(!Number.isSafeInteger(latency)||latency<0||latency>60000)throw Error('invalid LATENCY_MS');
await db.query(`CREATE SCHEMA IF NOT EXISTS mock_game;
 CREATE TABLE IF NOT EXISTS mock_game.attempts(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 reference text NOT NULL,game_uid text NOT NULL,sku text NOT NULL,qty integer NOT NULL CHECK(qty>0),
 outcome text NOT NULL CHECK(outcome IN ('SUCCESS','FAILED')),created_at timestamptz NOT NULL DEFAULT now());
 CREATE INDEX IF NOT EXISTS attempts_reference_idx ON mock_game.attempts(reference);`);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function send(res,status,value){if(res.destroyed)return;res.writeHead(status,{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY'});res.end(JSON.stringify(value));}
async function read(req){let n=0;const chunks=[];for await(const c of req){n+=c.length;if(n>65536)throw Error('body too large');chunks.push(c);}return JSON.parse(Buffer.concat(chunks).toString());}
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost');
  if(req.method==='GET'&&url.pathname==='/healthz')return send(res,200,{status:'ok'});
  if(req.method==='POST'&&url.pathname==='/topups'){
   const {reference,game_uid,sku,qty}=await read(req);
   if(typeof reference!=='string'||reference.length<1||reference.length>255||typeof game_uid!=='string'||game_uid.length<1||game_uid.length>100||typeof sku!=='string'||sku.length<1||sku.length>100||!Number.isSafeInteger(qty)||qty<1||qty>1000)return send(res,400,{error:'invalid topup'});
   const r=Math.random(),mode=r<fail?'FAIL':r<fail+timeout?'TIMEOUT':r<fail+timeout+successTimeout?'SUCCESS_TIMEOUT':'SUCCESS';
   const outcome=['FAIL','TIMEOUT'].includes(mode)?'FAILED':'SUCCESS';
   // No unique constraint on reference; provider is deliberately NOT idempotent.
   await db.query('INSERT INTO mock_game.attempts(reference,game_uid,sku,qty,outcome) VALUES($1,$2,$3,$4,$5)',[reference,game_uid,sku,qty,outcome]);
   console.log(JSON.stringify({mode,outcome})); // never log game UID
   await sleep(latency+(['TIMEOUT','SUCCESS_TIMEOUT'].includes(mode)?10000:0));
   return send(res,outcome==='SUCCESS'?200:503,{reference,status:outcome});
  }
  if(req.method==='GET'&&url.pathname.startsWith('/topups/')){
   const ref=decodeURIComponent(url.pathname.slice('/topups/'.length));
   const result=(await db.query("SELECT count(*)::int AS attempts,count(*) FILTER(WHERE outcome='SUCCESS')::int AS successes FROM mock_game.attempts WHERE reference=$1",[ref])).rows[0];
   await sleep(latency);
   return result.attempts?send(res,200,{reference:ref,status:result.successes?'SUCCESS':'FAILED',...result}):send(res,404,{reference:ref,status:'NOT_FOUND',attempts:0,successes:0});
  }
  if(req.method==='GET'&&url.pathname==='/stats'){
   const {rows}=await db.query("SELECT reference,count(*) FILTER(WHERE outcome='SUCCESS')::int AS successes FROM mock_game.attempts GROUP BY reference ORDER BY reference");
   await sleep(latency);return send(res,200,Object.fromEntries(rows.map(x=>[x.reference,x.successes])));
  }
  return send(res,404,{error:'not found'});
 }catch(e){console.error('mock-game request error');send(res,500,{error:'provider unavailable'});}
});
server.listen(Number(process.env.PORT??3000),'0.0.0.0');
process.on('SIGTERM',()=>{server.close(()=>db.end());});
