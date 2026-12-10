// POST /api/v1/orders — สร้างออเดอร์
// (Idempotency-Key จะเพิ่มในก้าวถัดไป)

import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { config } from '../config.js';
import type { PaymentMethod } from '../domain/pricing.js';
import { createOrder } from '../orders/create-order.js';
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
      const order = await createOrder(
        db,
        {
          email: body.email.trim().toLowerCase(), // อีเมลเก็บตัวพิมพ์เล็กเสมอ
          gameUid: body.game_uid,
          items: body.items,
          ...(body.voucher_code !== undefined ? { voucherCode: body.voucher_code } : {}),
          method: body.payment_method,
        },
        config.orderTtlSeconds,
      );
      return reply.code(201).send(order);
    },
  );
}
