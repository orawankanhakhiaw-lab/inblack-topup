import {createHash} from 'node:crypto';
// Stable correlation only, never an authorization credential or a distributed tracing span.
export function orderTraceId(orderId:string):string {
 return createHash('sha256').update('inblack:order:'+orderId).digest('hex').slice(0,32);
}
