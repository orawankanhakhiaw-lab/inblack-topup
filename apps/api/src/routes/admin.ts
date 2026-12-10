import type {FastifyInstance} from 'fastify';
import type {Pool} from 'pg';
import {login,requireFinance} from '../admin/auth.js';
import {requestRefund} from '../admin/refund.js';
import {requireIdempotencyKey,requestHash,withIdempotency} from '../http/idempotency.js';
import {HttpError} from '../http/problem.js';

export function registerAdminRoutes(app:FastifyInstance,db:Pool){
 app.post<{Body:{email:string;password:string}}>('/api/v1/admin/login',{
  schema:{body:{type:'object',required:['email','password'],additionalProperties:false,properties:{email:{type:'string',minLength:1,maxLength:254},password:{type:'string',minLength:1,maxLength:72}}}}
 },async(req,reply)=>reply.header('cache-control','no-store').send(await login(db,req.body.email,req.body.password)));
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
