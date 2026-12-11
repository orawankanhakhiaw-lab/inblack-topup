import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';

// Compose versions emit either a JSON array or newline-delimited JSON.
export function workerState(raw){
 const text=raw.trim();
 if(!text)return undefined;
 const rows=text.startsWith('[')?JSON.parse(text):text.split(/\r?\n/).map(line=>JSON.parse(line));
 assert.ok(Array.isArray(rows),'unexpected Compose ps output');
 assert.ok(rows.length<=1,'expected exactly one Worker container');
 return rows[0];
}

// Each subprocess receives only the remaining budget; no unbounded polling.
export async function waitWorkerExit(read,{timeoutMs=15000,intervalMs=250,now=()=>performance.now(),sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 const deadline=now()+timeoutMs;
 let last;
 while(now()<deadline){
  last=workerState(await read(Math.max(1,Math.floor(deadline-now()))));
  if(now()>=deadline)break;
  if(last?.State==='exited'){
   assert.equal(last.ExitCode,137,'Worker must exit via SIGKILL (137)');
   return last;
  }
  const remaining=deadline-now();
  if(remaining>0)await sleep(Math.min(intervalMs,remaining));
 }
 throw Error('Timed out waiting for Worker exit; last state='+String(last?.State??'not visible')+', exit code='+String(last?.ExitCode??'unknown'));
}
