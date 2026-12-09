// GET /api/v1/products และ GET /api/v1/products/{slug}  (public, ไม่ต้อง login)

import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { HttpError } from '../http/problem.js';

type ProductRow = {
  sku: string;
  slug: string;
  name: string;
  price_satang: number;
  stock: number | null;
  per_email_limit: number | null;
  per_order_limit: number | null;
};

const COLUMNS = 'sku, slug, name, price_satang, stock, per_email_limit, per_order_limit';

// สิ่งที่ส่งให้ภายนอกเห็น (เงินเป็นสตางค์จำนวนเต็ม ; stock = null แปลว่าไม่จำกัด)
function toDto(r: ProductRow) {
  return {
    sku: r.sku,
    slug: r.slug,
    name: r.name,
    price_satang: r.price_satang,
    stock: r.stock,
    limits: { per_email: r.per_email_limit, per_order: r.per_order_limit },
  };
}

export function registerProductRoutes(app: FastifyInstance, db: Pool): void {
  app.get('/api/v1/products', async (_request, reply) => {
    const { rows } = await db.query<ProductRow>(
      `SELECT ${COLUMNS} FROM products WHERE active ORDER BY price_satang, sku`,
    );
    // cache ได้สั้น ๆ (สต็อก flash sale เปลี่ยนเร็ว จึงไม่นาน)
    reply.header('Cache-Control', 'public, max-age=5');
    return { items: rows.map(toDto) };
  });

  app.get<{ Params: { slug: string } }>('/api/v1/products/:slug', async (request, reply) => {
    const { rows } = await db.query<ProductRow>(
      `SELECT ${COLUMNS} FROM products WHERE active AND slug = $1`,
      [request.params.slug],
    );
    const row = rows[0];
    if (!row) throw new HttpError(404, 'NOT_FOUND', 'product not found');
    reply.header('Cache-Control', 'public, max-age=5');
    return toDto(row);
  });
}
