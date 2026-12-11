import {registerMutationGate,registerTestReset} from './testing/reset.js';
import {registerCustomerRoutes} from './routes/customer.js';
import Fastify from 'fastify';
import {registerMetrics} from './observability/metrics.js';
import pg from 'pg';
import { Redis } from 'ioredis';
import { config } from './config.js';
import { runMigrations } from './db/migrate.js';
import { runSeed } from './db/seed.js';
import { registerErrorHandling } from './http/problem.js';
import { registerProductRoutes } from './routes/products.js';
import { registerOrderRoutes } from './routes/orders.js';
import { registerPaymentWebhook } from './routes/payment-webhook.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerTrackingRoutes } from './routes/tracking.js';
import { registerOrderEventRoutes } from './routes/order-events.js';
import { OrderEventHub } from './realtime/notifications.js';
import { registerSecurity, serializeError, requestId } from './http/security.js';
import { registerQuoteRoute } from './routes/quote.js';

const app = Fastify({
  logger: { level: config.logLevel, serializers: { err: serializeError } },
  disableRequestLogging: true,
  requestIdHeader: false,
  genReqId: requestId,
  trustProxy: (_address, hop) => hop === 0, // one trusted Docker Nginx hop; API ports are not published
  // ตรวจข้อมูลเข้าแบบเข้มงวด: ไม่แปลงชนิดให้เอง ("2" ไม่ถูกแปลงเป็น 2) และไม่ลบฟิลด์เกินเงียบ ๆ
  ajv: { customOptions: { coerceTypes: false, removeAdditional: false } },
});

const db = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });
db.on('error', (err) => app.log.error({ err }, 'postgres pool error'));

const redis = new Redis(config.redisUrl, {
  maxRetriesPerRequest: 1,
  commandTimeout: 1500,
  enableOfflineQueue: false, // Redis ล่ม -> ล้มเหลวทันที ไม่ค้างรอ
});
redis.on('error', (err) => app.log.warn({ err }, 'redis error'));

registerSecurity(app);
registerMetrics(app,db,config.instanceName);

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms)),
  ]);
}

// liveness: "โปรเซสยังมีชีวิต" (ไม่แตะ DB)
app.get('/healthz', async () => ({ status: 'ok', instance: config.instanceName }));

// readiness: "พร้อมรับงานจริงไหม" -> DB หรือ Redis ล่มต้องตอบ 503 (โจทย์บังคับ)
app.get('/readyz', async (_req, reply) => {
  const checks = { postgres: false, redis: false };
  try {
    await withTimeout(db.query('SELECT 1'), 1000);
    checks.postgres = true;
  } catch { /* ปล่อยเป็น false */ }
  try {
    await withTimeout(redis.ping(), 1000);
    checks.redis = true;
  } catch { /* ปล่อยเป็น false */ }

  const ok = checks.postgres && checks.redis;
  return reply.code(ok ? 200 : 503).send({
    status: ok ? 'ready' : 'not_ready',
    instance: config.instanceName,
    checks,
  });
});

registerErrorHandling(app);
app.addHook('onRequest', async (_req, reply) => { reply.header('X-Instance', config.instanceName); });
const gate=config.appEnv==='test'?new pg.Pool({connectionString:config.databaseUrl,max:12}):undefined;
gate?.on('error',err=>app.log.error({err},'test gate pool error'));
if(gate){
 registerMutationGate(app,gate);
 registerTestReset(app,config.appEnv,gate,redis);
}
registerProductRoutes(app, db);
registerQuoteRoute(app, db);
registerOrderRoutes(app, db);
registerTrackingRoutes(app, db, redis);
registerCustomerRoutes(app,db,redis);
const eventHub = new OrderEventHub(redis, app.log);
registerOrderEventRoutes(app, db, redis, eventHub, config.instanceName);
registerAdminRoutes(app, db);
registerPaymentWebhook(app, db, config.paymentWebhookSecret);

async function shutdown(signal: string) {
  app.log.info({ signal }, 'shutting down');
  await app.close();
  await db.end();
  await gate?.end();
  redis.disconnect();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

// สร้าง/อัปเดตตารางให้เรียบร้อยก่อนเริ่มรับคำขอ (ถ้าพัง โปรแกรมจะหยุดและ Docker เปิดใหม่ให้)
try {
  await runMigrations(db, app.log);
  await runSeed(db, app.log);
  await app.listen({ host: '0.0.0.0', port: config.port });
} catch (err) {
  app.log.fatal({err}, 'API startup failed');
  process.exit(1);
}
