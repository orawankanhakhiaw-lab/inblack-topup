// POST /api/v1/orders — สร้างออเดอร์
// บังคับ Idempotency-Key เพื่อให้ retry ไม่สร้างออเดอร์ซ้ำ

import {orderTraceId} from '../http/trace.js';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { config } from '../config.js';
import type { PaymentMethod } from '../domain/pricing.js';
import { createInTransaction } from '../orders/create-order.js';
import { requireIdempotencyKey, requestHash, withIdempotency } from '../http/idempotency.js';
import { CONFIG_LOCK } from '../admin/management.js';
import { quoteBodySchema } from './quote.js';

type CreateOrderBody = {
  items: Array<{ sku: string; quantity: number }>;
  voucher_code?: string;
  payment_method: PaymentMethod;
  email: string;
  game_uid: string;
};

const createOrderBodySchema = {
  type: 'object',
  required: ['items', 'payment_method', 'email', 'game_uid'],
  additionalProperties: false,
  properties: {
    ...quoteBodySchema.properties,
    // รูปแบบอีเมลแบบพื้นฐาน (ไม่พึ่งปลั๊กอินเสริม)
    email: { type: 'string', maxLength: 254, pattern: '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$' },
    game_uid: { type: 'string', pattern: '^[A-Za-z0-9_-]{3,32}$' },
  },
} as const;

export function registerOrderRoutes(app: FastifyInstance, db: Pool): void {
  app.post<{ Body: CreateOrderBody }>(
    '/api/v1/orders',
    { schema: { body: createOrderBodySchema } },
    async (request, reply) => {
      const body = request.body;
      const key = requireIdempotencyKey(request.headers['idempotency-key']);
      const result = await withIdempotency(db, 'orders.create', key, requestHash(body), request.id, async (client) => {
        await client.query('SELECT pg_advisory_xact_lock_shared($1)', [CONFIG_LOCK]);
        const order = await createInTransaction(
          client,
          {
            email: body.email.trim().toLowerCase(), // อีเมลเก็บตัวพิมพ์เล็กเสมอ
            gameUid: body.game_uid,
            items: body.items,
            ...(body.voucher_code !== undefined ? { voucherCode: body.voucher_code } : {}),
            method: body.payment_method,
          },
          config.orderTtlSeconds,
        );
        return { status: 201, body: JSON.stringify(order) };
      });
      if(result.status===201){
        const order=JSON.parse(result.body) as {order_id:string};
        request.log.info({request_id:request.id,trace_id:orderTraceId(order.order_id)},'order creation response');
      }
      return reply.code(result.status)
        .type(result.status >= 400 ? 'application/problem+json' : 'application/json')
        .send(result.body);
    },
  );
}
