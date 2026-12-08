// ตัวรัน migration: สร้าง/แก้โครงสร้างฐานข้อมูลจากไฟล์ .sql ที่เรียงเลขไว้ใน apps/api/migrations
//
// กติกา 3 ข้อ
//  1) ไฟล์ migration ที่ถูกรันไปแล้ว "ห้ามแก้" (ถ้าจะเปลี่ยนโครงสร้าง ให้สร้างไฟล์เลขถัดไป)
//  2) แต่ละไฟล์รันใน transaction เดียว: สำเร็จทั้งไฟล์หรือไม่เกิดอะไรเลย
//  3) api-1 กับ api-2 เปิดพร้อมกันได้ เพราะใช้ advisory lock ให้ทำทีละตัว

import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';

// เลขกุญแจสำหรับ lock (เลขอะไรก็ได้ ขอแค่ทุก replica ใช้เลขเดียวกัน)
const MIGRATION_LOCK_ID = 727001;

// ทั้งตอนรันจาก src/db (dev) และ dist/db (docker) โฟลเดอร์ migrations อยู่ที่ ../../migrations
export const MIGRATIONS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../migrations',
);

function checksumOf(sql: string): string {
  // ทำ CRLF (Windows) ให้เป็น LF ก่อน ไม่งั้นไฟล์เดียวกันจะได้ checksum ต่างกันตามเครื่อง
  return createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex');
}

/** รัน migration ที่ยังไม่เคยรัน คืนรายชื่อที่เพิ่งรันในรอบนี้ */
export async function runMigrations(
  pool: Pool,
  log: Pick<FastifyBaseLogger, 'info'>,
  dir: string = MIGRATIONS_DIR,
): Promise<string[]> {
  // ต้องใช้ connection เดียวตลอด เพราะ advisory lock ผูกกับ connection
  const client = await pool.connect();
  const appliedNow: string[] = [];
  try {
    await client.query('SELECT pg_advisory_lock($1::bigint)', [MIGRATION_LOCK_ID]);

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version    text PRIMARY KEY,
        checksum   text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`);

    const res = await client.query<{ version: string; checksum: string }>(
      'SELECT version, checksum FROM schema_migrations',
    );
    const applied = new Map(res.rows.map((r) => [r.version, r.checksum]));

    const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();

    for (const file of files) {
      const version = file.replace(/\.sql$/, '');
      const sql = await readFile(path.join(dir, file), 'utf8');
      const checksum = checksumOf(sql);

      const previous = applied.get(version);
      if (previous !== undefined) {
        if (previous !== checksum) {
          throw new Error(`migration ${version} was modified after it was applied`);
        }
        continue; // รันไปแล้ว ข้าม
      }

      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)', [
          version,
          checksum,
        ]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
      appliedNow.push(version);
      log.info({ migration: version }, 'migration applied');
    }

    if (appliedNow.length === 0) log.info({}, 'database schema is up to date');
    return appliedNow;
  } finally {
    await client.query('SELECT pg_advisory_unlock($1::bigint)', [MIGRATION_LOCK_ID]).catch(() => undefined);
    client.release();
  }
}
