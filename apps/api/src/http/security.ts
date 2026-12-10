import {randomUUID} from 'node:crypto';
import type {FastifyInstance} from 'fastify';
import type {IncomingMessage} from 'node:http';

// No request parameters, IP, headers, URLs, bodies, error text or database detail.
export const API_SECURITY_HEADERS={
 'X-Content-Type-Options':'nosniff',
 'X-Frame-Options':'DENY',
 'Referrer-Policy':'no-referrer',
 'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
 'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
} as const;
export function safeError(error:unknown):{kind:string;code?:string}{
 // PG errors can include key values in detail/message; never serialize the error object.
 const e=error as {code?:unknown}|null;
 const code=e?.code;
 return typeof code==='string'&&/^[0-9A-Z]{5}$/.test(code)?{kind:'error',code}:{kind:'error'};
}
// Fastify's serializer contract requires these keys; values are fixed, never the raw error.
export const serializeError=(error:unknown)=>({type:'Error',message:'redacted',stack:'',...safeError(error)});
export function requestId(req:Pick<IncomingMessage,'headers'>):string{
 const value=req.headers['x-request-id'];
 return typeof value==='string'&&/^[a-f0-9]{32}$/.test(value)?value:randomUUID();
}
export function registerSecurity(app:FastifyInstance){
 app.addHook('onRequest',async(_req,reply)=>{
  reply.headers(API_SECURITY_HEADERS);
  reply.header('Cache-Control','no-store');
 });
 // Only fixed route templates, not user-supplied path/query. No raw requests/responses.
 app.addHook('onResponse',async(req,reply)=>{
  req.log.info({method:req.method,route:req.routeOptions.url??'unmatched',status:reply.statusCode,duration_ms:Math.round(reply.elapsedTime)},'request completed');
 });
}
