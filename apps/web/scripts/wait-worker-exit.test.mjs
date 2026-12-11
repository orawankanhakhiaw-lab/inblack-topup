import {test} from 'node:test';
import assert from 'node:assert/strict';
import {waitWorkerExit,workerState} from './wait-worker-exit.mjs';
const row=(State,ExitCode)=>JSON.stringify({State,ExitCode});
function fixture(values){
 let time=0,calls=0;
 const budgets=[];
 return {read:remaining=>{calls++;budgets.push(remaining);return values.shift()??row('running',0);},opts:{timeoutMs:1000,intervalMs:250,now:()=>time,sleep:async ms=>{time+=ms;}},budgets,calls:()=>calls};
}
test('waits through running and empty output, accepts exited 137 in array format',async()=>{
 const f=fixture([row('running',0),'',JSON.stringify([{State:'exited',ExitCode:137}])]);
 assert.equal((await waitWorkerExit(f.read,f.opts)).ExitCode,137);
 assert.deepEqual(f.budgets,[1000,750,500]);
});
test('accepts NDJSON exited 137',async()=>{
 const f=fixture([row('exited',137)+'\n']);
 assert.equal((await waitWorkerExit(f.read,f.opts)).State,'exited');
});
test('rejects wrong exit code without treating it as successful kill',async()=>{
 const f=fixture([row('exited',0)]);
 await assert.rejects(waitWorkerExit(f.read,f.opts),/SIGKILL/);
 assert.equal(f.calls(),1);
});
test('times out on running status with bounded subprocess budgets',async()=>{
 const f=fixture([]);
 await assert.rejects(waitWorkerExit(f.read,f.opts),/Timed out.*running/);
 assert.deepEqual(f.budgets,[1000,750,500,250]);
});
test('rejects late exit beyond deadline',async()=>{
 let now=0;
 await assert.rejects(waitWorkerExit(()=>{now=1001;return row('exited',137);},{timeoutMs:1000,now:()=>now}),/Timed out/);
});
test('rejects invalid or multiple rows',()=>{
 assert.throws(()=>workerState('not JSON'));
 assert.throws(()=>workerState('['+row('running',0)+','+row('exited',137)+']'),/exactly one/);
});
