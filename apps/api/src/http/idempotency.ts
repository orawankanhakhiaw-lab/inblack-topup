// ใช้ PostgreSQL เป็นแหล่งความจริงร่วมกันของ API ทั้งสองตัว
import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { DomainError } from '../domain/errors.js';
import { errorToProblem, HttpError } from './problem.js';

export interface StoredResponse {
  status: number;
  body: string;
}

export function requireIdempotencyKey(value: unknown): string {
  if (value === undefined) {
    throw new HttpError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key is required');
  }
  // คีย์เป็น opaque token: ไม่ trim หรือเปลี่ยนตัวพิมพ์; ปฏิเสธ header ที่ถูก join ด้วย comma
  if (typeof value !== 'string' || !/^[\x21-\x2B\x2D-\x7E]{1,255}$/.test(value)) {
    throw new HttpError(400, 'INVALID_IDEMPOTENCY_KEY', 'Idempotency-Key must be 1-255 visible ASCII characters without commas');
  }
  return value;
}

// JSON object ไม่สนลำดับ property; array ยังรักษาลำดับเดิม
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return '{' + Object.keys(obj).sort().map(k => JSON.stringify(k) + ':' + canonicalJson(obj[k])).join(',') + '}';
  }
  return JSON.stringify(value);
}

export function requestHash(body: unknown): string {
  return createHash('sha256').update(canonicalJson(body)).digest('hex');
}

export async function withIdempotency(
  db: Pool,
  scope: string,
  key: string,
  hash: string,
  requestId: string,
  execute: (client: PoolClient) => Promise<StoredResponse>,
): Promise<StoredResponse> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // PK ทำให้คำขอซ้ำรอ COMMIT/ROLLBACK; คีย์หมดอายุใช้ใหม่ได้อย่าง atomic
    const claimed = await client.query(
      `INSERT INTO idempotency_keys (scope, idem_key, request_hash)
       VALUES ($1, $2, $3)
       ON CONFLICT (scope, idem_key) DO UPDATE
       SET request_hash = EXCLUDED.request_hash, response_status = NULL, response_body = NULL,
           created_at = clock_timestamp(), expires_at = clock_timestamp() + interval '48 hours'
       WHERE idempotency_keys.expires_at <= clock_timestamp()
       RETURNING idem_key`,
      [scope, key, hash],
    );
    if (claimed.rowCount === 0) {
      // แถว conflict ถูกล็อกโดย INSERT ... ON CONFLICT แล้ว
      const found = await client.query<{ request_hash: string; response_status: number | null; response_body: string | null }>(
        'SELECT request_hash, response_status, response_body FROM idempotency_keys WHERE scope = $1 AND idem_key = $2',
        [scope, key],
      );
      const row = found.rows[0];
      if (!row) throw new Error('idempotency row missing');
      if (row.request_hash !== hash) {
        throw new HttpError(422, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key was already used with a different body');
      }
      if (row.response_status === null || row.response_body === null) throw new Error('idempotency response missing');
      await client.query('COMMIT');
      return { status: row.response_status, body: row.response_body };
    }

    // ถ้ากฎธุรกิจไม่ผ่าน คืนการเปลี่ยนแปลงของออเดอร์ แต่เก็บผล 4xx เดิมไว้สำหรับ replay
    await client.query('SAVEPOINT business_operation');
    let result: StoredResponse;
    try {
      result = await execute(client);
    } catch (err) {
      if (!(err instanceof DomainError) && !(err instanceof HttpError && err.status >= 400 && err.status < 500)) throw err; // 5xx ไม่ cache: rollback ทุกอย่างเพื่อ retry
      await client.query('ROLLBACK TO SAVEPOINT business_operation');
      const problem = errorToProblem(err, requestId);
      result = { status: problem.status, body: JSON.stringify(problem) };
    }
    await client.query('RELEASE SAVEPOINT business_operation');
    await client.query(
      `UPDATE idempotency_keys SET response_status = $3, response_body = $4,
           expires_at = clock_timestamp() + interval '48 hours'
       WHERE scope = $1 AND idem_key = $2`,
      [scope, key, result.status, result.body],
    );
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
