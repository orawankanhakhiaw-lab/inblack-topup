import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {verifyBuildImages} from './verify-build-images.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));process.chdir(root);
const project='inblack-ci-'+process.pid+'-'+randomUUID().slice(0,8);
const ports={PROXY_HOST_PORT:'18080',POSTGRES_HOST_PORT:'15433',MOCK_PAY_HOST_PORT:'18081',MOCK_GAME_HOST_PORT:'18082',MAILPIT_WEB_HOST_PORT:'18025',MAILPIT_SMTP_HOST_PORT:'11025'};
const env={...process.env,...ports,APP_ENV:'test',POSTGRES_USER:'inblack',POSTGRES_PASSWORD:'inblack_dev_password',POSTGRES_DB:'inblack',ORDER_TTL_SECONDS:'900',
 PUBLIC_SITE_URL:'http://localhost:18080',CUSTOMER_ORIGIN:'http://localhost:18080',OTP_SECRET:'local-demo-otp-secret-change-before-real-use',PAYMENT_WEBHOOK_SECRET:'whsec_test_inblackm_2026',
 P4_TEST_PROJECT:project,FULFILLMENT_TEST_PAUSE_MS:'0',WORKER_FULFILLMENT_ENABLED:'true',FAIL_RATE:'0',TIMEOUT_RATE:'0',SUCCESS_BUT_TIMEOUT_RATE:'0',LATENCY_MS:'0',
 P0_TEST_BASE_URL:'http://localhost:18080',P0_TEST_DATABASE_URL:'postgres://inblack:inblack_dev_password@localhost:15433/inblack',P0_TEST_MOCK_URL:'http://localhost:18081',P0_TEST_GAME_URL:'http://localhost:18082',
 P0_TEST_MAILPIT_URL:'http://localhost:18025',P0_TEST_SMTP_PORT:'11025',P0_TEST_CONFIRM:'DISPOSABLE_DATABASE',P1_TEST_CONFIRM:'DISPOSABLE_DATABASE',P2_TEST_CONFIRM:'DISPOSABLE_DATABASE',P2_CONTRACT_CONFIRM:'DISPOSABLE_DATABASE',P3_TEST_CONFIRM:'DISPOSABLE_DATABASE',
 P0_TEST_WAIT_DELAY:'1',P1_SSE_MODE:'normal',P0_TEST_WORKER_MODE:'success'};
delete env.P1_CHROMIUM_PATH;
const npm=process.platform==='win32'?'npm.cmd':'npm';
function run(cmd,args,opts={}){
 console.log('\n> '+cmd+' '+args.join(' '));
 const result=spawnSync(cmd,args,{cwd:root,env,stdio:'inherit',...opts,...(process.platform==='win32'&&cmd===npm?{shell:true}:{})});
 if(result.error)throw result.error;if(result.status!==0)throw Error('command failed: '+cmd+' '+args.join(' ')+' ('+result.status+')');
}
const npmRun=(folder,args)=>run(npm,args,{cwd:path.join(root,folder)});
const docker=(...args)=>run('docker',['compose','-f','docker-compose.yml','-p',project,...args]);
const node=(file)=>run(process.execPath,[file]);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function ready(url){for(let i=0;i<120;i++){try{if((await fetch(url,{signal:AbortSignal.timeout(3000)})).ok)return;}catch{}await sleep(1000);}throw Error('readiness failed: '+url);}
const base=env.P0_TEST_BASE_URL;
const flush=()=>docker('exec','-T','redis','redis-cli','FLUSHDB');
const suite=file=>{node(file);flush();};
if(!process.argv.includes('--stack-only')){
 console.log('=== LINT ===');npmRun('.', ['run','lint']);npmRun('.', ['run','contract:spec']);
 for(const folder of ['apps/api','apps/web'])npmRun(folder,['ci']);
 console.log('=== TYPECHECK ===');for(const folder of ['apps/api','apps/web'])npmRun(folder,['run','typecheck']);
 console.log('=== UNIT ===');npmRun('apps/api',['test']);
 npmRun('apps/web',['exec','--','playwright','install','chromium']);
}
run(process.execPath,['--test','scripts/verify-build-images.test.mjs','apps/web/scripts/wait-worker-exit.test.mjs']);
console.log('=== INTEGRATION (isolated '+project+') ===');
let started=false;
try{
 // Abort before startup if any dedicated host port is already in use. No reuse of another DB.
 for(const port of Object.values(ports)){
  const {createConnection}=await import('node:net');
  await new Promise((resolve,reject)=>{const c=createConnection({host:'127.0.0.1',port:Number(port)});c.once('connect',()=>{c.destroy();reject(Error('test port occupied: '+port));});c.once('error',e=>e.code==='ECONNREFUSED'?resolve():reject(e));});
 }
 started=true;docker('up','-d','--build');docker('up','-d','--force-recreate','proxy');
 await ready(base+'/readyz');await ready(base+'/metrics/api-1');await ready(base+'/metrics/api-2');await ready(base+'/web-healthz');await ready(env.P0_TEST_MOCK_URL+'/healthz');await ready(env.P0_TEST_GAME_URL+'/healthz');await ready(env.P0_TEST_MAILPIT_URL+'/api/v1/messages');
 docker('exec','-T','proxy','nginx','-t');node('scripts/p0-compose-smoke.mjs');node('scripts/p1-security.mjs');node('apps/api/scripts/p2-metrics.mjs');
 node('apps/api/scripts/p4-reset.mjs');
 if(process.argv.includes('--reset-only')){
  console.log('ALL TARGETED RESET CHECKS PASSED');
 }else if(process.argv.includes('--remaining-only')){
  node('apps/api/scripts/p4-receipt.mjs');node('apps/web/scripts/p2-seo.mjs');node('apps/web/scripts/p4-reliability.mjs');
  node('apps/web/scripts/p3-a11y.mjs');
  console.log('ALL TARGETED REMAINING CHECKS PASSED (see Lighthouse scores separately)');
 }else if(process.argv.includes('--reliability-only')){
  node('apps/web/scripts/p4-reliability.mjs');console.log('ALL TARGETED RELIABILITY CHECKS PASSED');
 }else if(process.argv.includes('--a11y-only')){
  node('apps/web/scripts/p3-a11y.mjs');console.log('ALL TARGETED ACCESSIBILITY CHECKS PASSED');
 }else if(process.argv.includes('--management-only')){
  node('apps/web/scripts/p3-management.mjs');console.log('ALL TARGETED MANAGEMENT CHECKS PASSED');
 }else if(process.argv.includes('--recon-only')){
  node('apps/web/scripts/p3-reconciliation.mjs');console.log('ALL TARGETED RECONCILIATION CHECKS PASSED');
 }else if(process.argv.includes('--admin-only')){
  node('apps/api/scripts/p3-admin.mjs');node('apps/web/scripts/p3-admin-browser.mjs');docker('stop','worker');node('apps/web/scripts/p3-admin-actions.mjs');docker('start','worker');
  console.log('ALL TARGETED ADMIN CHECKS PASSED');
 }else{
 node('apps/api/scripts/p4-receipt.mjs');node('apps/web/scripts/p4-reliability.mjs');
 // 500 simultaneous calls from inside Docker network, avoiding Windows host NAT resets.
 const concurrency=readFileSync('apps/api/scripts/p0-concurrency.mjs','utf8');
 run('docker',['compose','-f','docker-compose.yml','-p',project,'exec','-T','-e','P0_TEST_CONFIRM=DISPOSABLE_DATABASE','-e','P0_TEST_NETWORK=compose','-e','P0_TEST_BASE_URL=http://proxy','-e','P0_TEST_DATABASE_URL=postgres://inblack:inblack_dev_password@postgres:5432/inblack','worker','node','--input-type=module','-'],{input:concurrency,stdio:['pipe','inherit','inherit']});
 env.WORKER_FULFILLMENT_ENABLED='false';docker('up','-d','--force-recreate','worker');node('apps/api/scripts/p0-payment.mjs');
 env.WORKER_FULFILLMENT_ENABLED='true';docker('up','-d','--force-recreate','worker');
 node('apps/api/scripts/p0-worker.mjs');
 env.SUCCESS_BUT_TIMEOUT_RATE='1';env.P0_TEST_WORKER_MODE='success-timeout';docker('up','-d','--force-recreate','mock-game');await ready(env.P0_TEST_GAME_URL+'/healthz');node('apps/api/scripts/p0-worker.mjs');
 env.SUCCESS_BUT_TIMEOUT_RATE='0';env.FAIL_RATE='1';env.P0_TEST_WORKER_MODE='fail';docker('up','-d','--force-recreate','mock-game');await ready(env.P0_TEST_GAME_URL+'/healthz');node('apps/api/scripts/p0-worker.mjs');
 env.FAIL_RATE='0';env.P0_TEST_WORKER_MODE='success';docker('up','-d','--force-recreate','mock-game');await ready(env.P0_TEST_GAME_URL+'/healthz');
 node('apps/api/scripts/p0-refund.mjs');suite('apps/api/scripts/p1-tracking.mjs');suite('apps/api/scripts/p1-sse.mjs');
 docker('stop','redis');env.P1_SSE_MODE='redis-down';node('apps/api/scripts/p1-sse.mjs');docker('start','redis');env.P1_SSE_MODE='normal';await ready(base+'/readyz');flush();
 suite('scripts/contract.mjs');
 console.log('=== E2E ===');suite('apps/web/scripts/p1-storefront.mjs');suite('apps/web/scripts/p2-otp.mjs');node('apps/web/scripts/p2-seo.mjs');node('apps/api/scripts/p3-admin.mjs');node('apps/web/scripts/p3-admin-browser.mjs');docker('stop','worker');node('apps/web/scripts/p3-admin-actions.mjs');docker('start','worker');node('apps/web/scripts/p3-reconciliation.mjs');node('apps/web/scripts/p3-management.mjs');run(process.execPath,['apps/web/scripts/p3-a11y.mjs','--axe-only']);
 console.log('=== BUILD IMAGE ===');docker('build');verifyBuildImages(run,project);
 console.log('ALL CI CHECKS PASSED');
 }
}catch(e){if(started){try{docker('ps','-a');docker('logs','--tail','100');}catch{}}throw e;}
finally{if(started)docker('down','-v','--remove-orphans');}
