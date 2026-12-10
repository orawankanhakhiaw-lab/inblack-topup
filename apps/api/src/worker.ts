// Separate process/container; reuses tested migration and payment expiry/refund logic.
import pg from 'pg';
import {config} from './config.js';
import {runMigrations} from './db/migrate.js';
import {runSeed} from './db/seed.js';
import {startPaymentBackground} from './payments/background.js';
import {startOrderNotifications} from './realtime/notifications.js';
import {startFulfillment} from './fulfillment/worker.js';
const db=new pg.Pool({connectionString:config.databaseUrl,max:10});
const log={warn:(obj:object,msg:string)=>console.warn(JSON.stringify({level:'warn',msg,...obj})),info:(obj:object,msg?:string)=>console.log(JSON.stringify({level:'info',msg,...obj})),error:(obj:object,msg:string)=>console.error(JSON.stringify({level:'error',msg,...obj}))};
db.on('error',err=>log.error({error:err.message},'worker postgres pool'));
await runMigrations(db,log);
await runSeed(db,log);
const stopNotifications=startOrderNotifications(config.databaseUrl,config.redisUrl,log);
const stopPayments=startPaymentBackground(db,config.mockPayUrl,config.paymentWebhookSecret,log);
const stopFulfillment=config.fulfillmentEnabled?startFulfillment(db,config.mockGameUrl,log):async()=>{};
log.info({fulfillment_enabled:config.fulfillmentEnabled},'worker started');
let stopping=false;
async function shutdown(){if(stopping)return;stopping=true;await Promise.all([stopPayments(),stopFulfillment(),stopNotifications()]);await db.end();}
process.on('SIGTERM',()=>void shutdown());
process.on('SIGINT',()=>void shutdown());
