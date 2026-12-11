import {withResetGate} from './testing/reset.js';
// Separate process/container; reuses tested migration and payment expiry/refund logic.
import pg from 'pg';
import {startReceipts} from './payments/receipt.js';
import {safeError} from './http/security.js';
import {config} from './config.js';
import {runMigrations} from './db/migrate.js';
import {runSeed} from './db/seed.js';
import {startPaymentBackground} from './payments/background.js';
import {startOrderNotifications} from './realtime/notifications.js';
import {startFulfillment} from './fulfillment/worker.js';
const db=new pg.Pool({connectionString:config.databaseUrl,max:10});
function write(level:'warn'|'info'|'error',obj:object,msg?:string){
 const o=obj as Record<string,unknown>;
 const fields:Record<string,unknown>={};
 if(o.err!==undefined||o.error!==undefined)fields.err=safeError(o.err??o.error);
 if(typeof o.migration==='string'&&/^[a-z0-9_]+$/.test(o.migration))fields.migration=o.migration;
 if(typeof o.trace_id==='string'&&/^[a-f0-9]{32}$/.test(o.trace_id))fields.trace_id=o.trace_id;
 if(typeof o.fulfillment_enabled==='boolean')fields.fulfillment_enabled=o.fulfillment_enabled;
 console[level=== 'info'?'log':level](JSON.stringify({level,msg,...fields}));
}
const log={warn:(obj:object,msg:string)=>write('warn',obj,msg),info:(obj:object,msg?:string)=>write('info',obj,msg),error:(obj:object,msg:string)=>write('error',obj,msg)};
db.on('error',err=>log.error({err},'worker postgres pool'));
try{await runMigrations(db,log);await runSeed(db,log);}
catch(err){log.error({err},'worker startup failed');process.exit(1);}
const stopNotifications=startOrderNotifications(config.databaseUrl,config.redisUrl,log);
const gate=config.appEnv==='test'?new pg.Pool({connectionString:config.databaseUrl,max:3}):undefined;
gate?.on('error',err=>log.error({err},'test gate pool error'));
const guard=async (fn:()=>Promise<void>)=>{if(gate)await withResetGate(gate,false,()=>undefined,async()=>{await fn();});else await fn();};
const stopPayments=startPaymentBackground(db,config.mockPayUrl,config.paymentWebhookSecret,log,guard);
const stopFulfillment=config.fulfillmentEnabled?startFulfillment(db,config.mockGameUrl,log,guard,config.fulfillmentTestPauseMs):async()=>{};
const stopReceipts=startReceipts(db,config.smtpHost,config.smtpPort,log,guard);
log.info({fulfillment_enabled:config.fulfillmentEnabled},'worker started');
let stopping=false;
async function shutdown(){if(stopping)return;stopping=true;await Promise.all([stopPayments(),stopFulfillment(),stopNotifications(),stopReceipts()]);await db.end();await gate?.end();}
process.on('SIGTERM',()=>void shutdown());
process.on('SIGINT',()=>void shutdown());
