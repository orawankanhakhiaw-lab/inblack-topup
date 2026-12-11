import type {FastifyInstance} from 'fastify';
import type {Pool} from 'pg';
import {login,logout,requireAdmin,requireFinance} from '../admin/auth.js';
import {requestRefund} from '../admin/refund.js';
import {requireIdempotencyKey,requestHash,withIdempotency} from '../http/idempotency.js';
import {HttpError} from '../http/problem.js';
import {audit,dashboard,detail,listOrders} from '../admin/queries.js';
import {retryFulfillment} from '../admin/retry.js';
import {reconcile,reconciliationHistory} from '../admin/reconciliation.js';
import {manage,managementList} from '../admin/management.js';
import {isValidOrderId} from '../domain/order-number.js';

export function registerAdminRoutes(app:FastifyInstance,db:Pool){
 app.post<{Body:{email:string;password:string}}>('/api/v1/admin/login',{
  schema:{body:{type:'object',required:['email','password'],additionalProperties:false,properties:{email:{type:'string',minLength:1,maxLength:254},password:{type:'string',minLength:1,maxLength:72}}}}
 },async(req,reply)=>reply.header('cache-control','no-store').send(await login(db,req.body.email,req.body.password)));
 app.get('/api/v1/admin/management',async req=>managementList(db,req.headers.authorization));
 app.post<{Params:{resource:'products'|'vouchers'|'admins'}}>('/api/v1/admin/management/:resource',{schema:{params:{type:'object',required:['resource'],properties:{resource:{enum:['products','vouchers','admins']}}}}},async req=>manage(db,req.headers.authorization,req.params.resource,req.body));
 app.post('/api/v1/admin/logout',async(req)=>logout(db,req.headers.authorization));
 app.get('/api/v1/admin/dashboard',async(req)=>{await requireAdmin(db,req.headers.authorization);return dashboard(db);});
 app.get<{Querystring:{status?:string;from?:string;to?:string;q?:string;limit?:string;cursor?:string}}>('/api/v1/admin/orders',{schema:{querystring:{type:'object',additionalProperties:false,properties:Object.fromEntries(['status','from','to','q','limit','cursor'].map(k=>[k,{type:'string',maxLength:2048}]))}}},async(req)=>{
  const admin=await requireAdmin(db,req.headers.authorization);return listOrders(db,admin,req.query);
 });
 app.get<{Params:{id:string}}>('/api/v1/admin/orders/:id',async(req)=>{
  const admin=await requireAdmin(db,req.headers.authorization);
  if(!isValidOrderId(req.params.id))throw new HttpError(404,'ORDER_NOT_FOUND','order not found');
  return detail(db,admin,req.params.id);
 });
 app.get<{Querystring:{order_id?:string;before?:string}}>('/api/v1/admin/audit-logs',{schema:{querystring:{type:'object',additionalProperties:false,properties:{order_id:{type:'string',maxLength:40},before:{type:'string',maxLength:18}}}}},async(req)=>{
  const admin=await requireAdmin(db,req.headers.authorization);
  if(admin.role==='viewer')throw new HttpError(403,'FORBIDDEN','support role required');
  return audit(db,admin,req.query.order_id,req.query.before);
 });
 void app.register(async scope=>{
  scope.addContentTypeParser('text/csv',{parseAs:'buffer'},(_req,body,done)=>done(null,body));
  scope.post<{Body:Buffer}>('/api/v1/admin/reconciliation',{bodyLimit:1048576},async(req)=>{
   const admin=await requireFinance(db,req.headers.authorization);
   if(!Buffer.isBuffer(req.body))throw new HttpError(415,'UNSUPPORTED_MEDIA_TYPE','text/csv required');
   return reconcile(db,admin.id,req.body);
  });
  scope.get('/api/v1/admin/reconciliation',async(req)=>{await requireFinance(db,req.headers.authorization);return reconciliationHistory(db);});
 });
 app.post<{Params:{id:string};Body:{reason:string}}>('/api/v1/admin/orders/:id/retry-fulfillment',{
  schema:{body:{type:'object',additionalProperties:false,required:['reason'],properties:{reason:{type:'string',minLength:1,maxLength:500}}}}
 },async(req,reply)=>{
  const admin=await requireAdmin(db,req.headers.authorization);
  if(admin.role==='viewer')throw new HttpError(403,'FORBIDDEN','support role required');
  const reason=req.body.reason.trim();if(!reason)throw new HttpError(422,'REASON_REQUIRED','retry reason required');
  const key=requireIdempotencyKey(req.headers['idempotency-key']);
  const result=await withIdempotency(db,'orders.retry:'+admin.id,key,requestHash({order_id:req.params.id,...req.body}),req.id,async c=>({status:202,body:JSON.stringify(await retryFulfillment(c,admin.id,req.params.id,reason))}));
  return reply.code(result.status).type(result.status>=400?'application/problem+json':'application/json').send(result.body);
 });
 app.post<{Params:{id:string};Body:{amount_satang:number;reason:string}}>('/api/v1/admin/orders/:id/refund',{
  schema:{params:{type:'object',required:['id'],properties:{id:{type:'string',pattern:'^ORD-[0-9]{13}-[0-9]{3}$'}}},
   body:{type:'object',required:['amount_satang','reason'],additionalProperties:false,properties:{amount_satang:{type:'integer',minimum:1,maximum:2147483647},reason:{type:'string',minLength:1,maxLength:500}}}}
 },async(req,reply)=>{
  const admin=await requireFinance(db,req.headers.authorization);
  const key=requireIdempotencyKey(req.headers['idempotency-key']);
  const reason=req.body.reason.trim();
  if(!reason)throw new HttpError(422,'REASON_REQUIRED','refund reason required');
  const result=await withIdempotency(db,'orders.refund:'+admin.id,key,requestHash({order_id:req.params.id,...req.body}),req.id,async c=>{
   const body=await requestRefund(c,admin.id,req.params.id,req.body.amount_satang,reason);
   return {status:202,body:JSON.stringify(body)};
  });
  return reply.code(result.status).type(result.status>=400?'application/problem+json':'application/json').send(result.body);
 });
}
