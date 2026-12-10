// รวมการอ่าน env ไว้ที่เดียว ที่อื่นห้ามอ่าน process.env ตรง ๆ
function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env: ${name}`);
  return v;
}

// This repository intentionally runs simulated providers and seeded test admins.
const appEnv=process.env.APP_ENV??'development';
if(!['development','test'].includes(appEnv))throw Error('This mock stack supports APP_ENV=development or test only; production deployment is not supported');
export const config = {
  appEnv,
  port: Number(process.env.PORT ?? 3000),
  instanceName: process.env.INSTANCE_NAME ?? 'api',
  databaseUrl: required('DATABASE_URL'),
  redisUrl: required('REDIS_URL'),
  orderTtlSeconds: Number(process.env.ORDER_TTL_SECONDS ?? 900),
  paymentWebhookSecret: process.env.PAYMENT_WEBHOOK_SECRET ?? 'whsec_test_inblackm_2026',
  mockGameUrl: process.env.MOCK_GAME_URL ?? 'http://mock-game:3000',
  fulfillmentEnabled: process.env.WORKER_FULFILLMENT_ENABLED !== 'false',
  mockPayUrl: process.env.MOCK_PAY_URL ?? 'http://mock-pay:3000',
  otpSecret: process.env.OTP_SECRET ?? 'local-demo-otp-secret-change-before-real-use',
  customerOrigin: process.env.CUSTOMER_ORIGIN ?? 'http://localhost:8080',
  smtpHost: process.env.SMTP_HOST ?? 'mailpit',
  smtpPort: Number(process.env.SMTP_PORT ?? 1025),
  logLevel: process.env.LOG_LEVEL ?? 'info',
} as const;
