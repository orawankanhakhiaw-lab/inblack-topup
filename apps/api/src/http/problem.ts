// รูปแบบ error เดียวทั้งระบบ ตาม RFC 9457 (Problem Details) + "code" ที่เครื่องอ่านได้
// ตัวอย่างที่ลูกค้า/ทีมตรวจจะได้รับ:
//   { "type":"about:blank", "title":"Not Found", "status":404,
//     "code":"NOT_FOUND", "detail":"product not found", "request_id":"..." }

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { DomainError, type DomainErrorCode } from '../domain/errors.js';

/** error ที่ฝั่ง HTTP ตั้งใจโยนเอง เช่น หาของไม่เจอ */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

// error ของกฎธุรกิจ (domain) -> HTTP status
// ใช้ Record<DomainErrorCode, ...> เพื่อให้ TypeScript บังคับ: เพิ่ม code ใหม่เมื่อไร ต้องมาใส่ status ที่นี่ด้วย
const DOMAIN_STATUS: Record<DomainErrorCode, number> = {
  EMPTY_CART: 422,
  INVALID_QUANTITY: 422,
  INVALID_AMOUNT: 422,
  VOUCHER_MIN_SPEND_NOT_MET: 422,
  INVALID_TRANSITION: 409,
  REASON_REQUIRED: 422,
  PRODUCT_NOT_FOUND: 422,
  VOUCHER_NOT_FOUND: 422,
  VOUCHER_EXHAUSTED: 409, // เรื่องที่ขึ้นกับ "สถานะตอนนี้" ของระบบ ใช้ 409
  PER_ORDER_LIMIT: 422,
  DUPLICATE_ITEM: 422,
  OUT_OF_STOCK: 409,
  PER_CUSTOMER_LIMIT: 409,
};

const TITLES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  422: 'Unprocessable Content',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  503: 'Service Unavailable',
};

export interface Problem {
  type: 'about:blank';
  title: string;
  status: number;
  code: string;
  detail: string;
  request_id: string;
}

function build(status: number, code: string, detail: string, requestId: string): Problem {
  return { type: 'about:blank', title: TITLES[status] ?? 'Error', status, code, detail, request_id: requestId };
}

/** แปลง error ทุกชนิดให้เป็น Problem (ฟังก์ชันล้วน ทดสอบง่าย) */
export function errorToProblem(error: unknown, requestId: string): Problem {
  if (error instanceof HttpError) {
    return build(error.status, error.code, error.message, requestId);
  }
  if (error instanceof DomainError) {
    return build(DOMAIN_STATUS[error.code], error.code, error.message, requestId);
  }
  if (typeof error === 'object' && error !== null) {
    // error ที่ Fastify สร้างเอง เช่น ข้อมูลไม่ตรง schema, JSON เสีย
    const o = error as { statusCode?: unknown; validation?: unknown; message?: unknown };
    // JSON parser / validation errors can echo attacker-submitted values.
    if (o.validation) {
      return build(400, 'VALIDATION_ERROR', 'request validation failed', requestId);
    }
    if (typeof o.statusCode === 'number' && o.statusCode >= 400 && o.statusCode < 500) {
      return build(o.statusCode, 'BAD_REQUEST', 'invalid request', requestId);
    }
  }
  // ที่เหลือคือบั๊กของเรา: ไม่บอกรายละเอียดภายในให้ภายนอกรู้ (ไปดูใน log ด้วย request_id)
  return build(500, 'INTERNAL_ERROR', 'unexpected error', requestId);
}

function send(reply: FastifyReply, problem: Problem): FastifyReply {
  return reply.code(problem.status).type('application/problem+json').send(JSON.stringify(problem));
}

export function registerErrorHandling(app: FastifyInstance): void {
  // ใส่ x-request-id ในทุกคำตอบ เพื่อให้ตามรอยจากคำตอบไปหา log ได้
  app.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
    reply.header('x-request-id', request.id);
  });

  app.setErrorHandler((error: unknown, request: FastifyRequest, reply: FastifyReply) => {
    const problem = errorToProblem(error, request.id);
    if (problem.status >= 500) {
      request.log.error({ err: error }, 'unhandled error');
    }
    return send(reply, problem);
  });

  app.setNotFoundHandler((request: FastifyRequest, reply: FastifyReply) => {
    return send(reply, errorToProblem(new HttpError(404, 'NOT_FOUND', 'route not found'), request.id));
  });
}
