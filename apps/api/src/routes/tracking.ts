import type {FastifyInstance} from 'fastify';
import type {Pool} from 'pg';
import {HttpError} from '../http/problem.js';
import {authorizeOrder,consumeTrackingAttempt,issueTrackingToken,normalizeEmail,normalizeOrderId,notFound,paddedLookup,TRACK_TOKEN_SECONDS,type TrackingRedis} from '../tracking/access.js';
import {readOrderView} from '../tracking/order-view.js';

export function registerTrackingRoutes(app:FastifyInstance,db:Pool,redis:TrackingRedis){
 app.post<{Body:{order_id:string;email:string}}>('/api/v1/orders/track',{
  schema:{body:{type:'object',additionalProperties:false,required:['order_id','email'],properties:{
   order_id:{type:'string',minLength:1,maxLength:100},email:{type:'string',minLength:1,maxLength:254}}}}
 },async(req,reply)=>{
  reply.header('Cache-Control','no-store');
  const id=normalizeOrderId(req.body.order_id),email=normalizeEmail(req.body.email);
  const retry=await consumeTrackingAttempt(redis,req.ip,id);
  if(retry>0){reply.header('Retry-After',String(retry));throw new HttpError(429,'RATE_LIMITED','too many tracking attempts');}
  return paddedLookup(async()=>{
   const view=await readOrderView(db,id,email);
   if(!view)throw notFound();
   const tracking_token=await issueTrackingToken(redis,id);
   return {...view,tracking_token,token_type:'Bearer',expires_in:TRACK_TOKEN_SECONDS};
  });
 });
 app.get<{Params:{id:string}}>('/api/v1/orders/:id',async(req,reply)=>{
  reply.header('Cache-Control','no-store');
  const id=normalizeOrderId(req.params.id);
  await authorizeOrder(db,redis,id,req.headers.authorization,req.headers.cookie);
  const view=await readOrderView(db,id);
  if(!view)throw notFound();
  return view;
 });
}
