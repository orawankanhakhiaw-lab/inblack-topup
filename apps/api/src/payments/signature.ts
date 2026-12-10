import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpError } from '../http/problem.js';

export function verifyPaymentSignature(rawBody: Buffer, header: unknown, secret: string, nowSeconds = Math.floor(Date.now()/1000)): void {
  // Match the exact spec; sign timestamp + dot + original bytes (not parsed JSON).
  const match = typeof header === 'string' ? /^t=(\d{1,12}),v1=([a-fA-F0-9]{64})$/.exec(header) : null;
  if (!match || !match[1] || !match[2] || Math.abs(nowSeconds - Number(match[1])) > 300) {
    throw new HttpError(401, 'INVALID_SIGNATURE', 'invalid or expired payment signature');
  }
  const expected = createHmac('sha256', secret).update(match[1] + '.').update(rawBody).digest();
  if (!timingSafeEqual(expected, Buffer.from(match[2], 'hex'))) {
    throw new HttpError(401, 'INVALID_SIGNATURE', 'invalid payment signature');
  }
}
