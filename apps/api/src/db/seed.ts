// ใส่ข้อมูลตั้งต้น (สินค้า โค้ดส่วนลด) จากไฟล์ seed/seed.sql
// รันได้ซ้ำปลอดภัย (ไฟล์ SQL ใช้ ON CONFLICT DO NOTHING) และต่อไป POST /_test/reset จะเรียกใช้ซ้ำ

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';

// ทั้ง src/db (dev) และ dist/db (docker) โฟลเดอร์ seed อยู่ที่ ../../seed
export const SEED_FILE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../seed/seed.sql',
);

export async function runSeed(
  pool: Pool,
  log: Pick<FastifyBaseLogger, 'info'>,
  file: string = SEED_FILE,
): Promise<void> {
  const sql = await readFile(file, 'utf8');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('COMMIT');
    log.info({}, 'seed data ensured');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
