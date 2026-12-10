import type {FastifyInstance,FastifyReply,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {Redis} from 'ioredis';
import {HttpError} from '../http/problem.js';
import {config} from '../config.js';
import {requestOtp,verifyOtp} from '../customer/otp.js';
import {cookie,customerSession,hash,mac,equal} from '../customer/session.js';
import {customerBadge,type OrderStatus} from '../domain/order-status.js';
import nodemailer from 'nodemailer';

const emailSchema={type:'string',minLength:3,maxLength:254};
const body=(verify=false)=>({type:'object',additionalProperties:false,required:verify?['email','code']:['email'],properties:{email:emailSchema,...verify?{code:{type:'string',pattern:'^[0-9]{6}$'}}:{}}});
function email(raw:string){const v=raw.trim().toLowerCase();if(!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(v))throw new HttpError(400,'VALIDATION_ERROR','invalid email');return v;}
function origin(req:FastifyRequest){
 if(req.headers.origin!==config.customerOrigin)throw new HttpError(403,'CSRF_REJECTED','invalid origin');
}
function limited(reply:FastifyReply,seconds:number):never{reply.header('Retry-After',String(seconds));throw new HttpError(429,'RATE_LIMITED','too many attempts');}
async function ipLimit(redis:Pick<Redis,'eval'>,req:FastifyRequest,reply:FastifyReply,scope:string){
 let result:number;
 try{result=Number(await redis.eval("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; if n>tonumber(ARGV[1]) then return math.max(1,redis.call('TTL',KEYS[1])) end; return 0",1,'customer:rate:'+scope+':'+hash(req.ip),scope==='send'?10:30));}
 catch{throw new HttpError(503,'AUTH_UNAVAILABLE','authentication temporarily unavailable');}
 if(!Number.isInteger(result)||result<0||result>60)throw new HttpError(503,'AUTH_UNAVAILABLE','authentication temporarily unavailable');
 if(result>0)limited(reply,result);
}
const unauthorized=()=>new HttpError(401,'CUSTOMER_AUTH_REQUIRED','customer login required');
export function registerCustomerRoutes(app:FastifyInstance,db:Pool,redis:Pick<Redis,'eval'>){
 const smtp=nodemailer.createTransport({host:config.smtpHost,port:config.smtpPort,secure:false,connectionTimeout:5000,greetingTimeout:5000,socketTimeout:5000});
 app.post<{Body:{email:string}}>('/api/v1/auth/otp/request',{schema:{body:body()}},async(req,reply)=>{
  origin(req);await ipLimit(redis,req,reply,'send');const address=email(req.body.email);
  const result=await requestOtp(db,config.otpSecret,address);
  if(result.retry)limited(reply,result.retry);
  try{await smtp.sendMail({from:'InBlack Top-Up <otp@inblack.test>',to:{address,name:''},subject:'InBlack login code',text:'Your InBlack login code: '+result.code+'\nExpires in 5 minutes. Do not share it.'});}
  catch{throw new HttpError(503,'AUTH_UNAVAILABLE','email temporarily unavailable; retry later');}
  return {sent:true,expires_in:300};
 });
 app.post<{Body:{email:string;code:string}}>('/api/v1/auth/otp/verify',{schema:{body:body(true)}},async(req,reply)=>{
  origin(req);await ipLimit(redis,req,reply,'verify');
  const result=await verifyOtp(db,config.otpSecret,email(req.body.email),req.body.code);
  if(result.retry)limited(reply,result.retry);
  if(!result.token)throw new HttpError(401,'OTP_INVALID','invalid or expired code');
  reply.header('Set-Cookie',cookie(result.token));return {authenticated:true};
 });
 app.get('/api/v1/auth/session',async(req)=>{
  const s=await customerSession(db,req.headers.cookie);if(!s)throw unauthorized();
  return {email:s.email,expires_at:s.expires_at,csrf_token:mac(config.otpSecret,'csrf:'+s.token)};
 });
 app.post('/api/v1/auth/logout',async(req,reply)=>{
  origin(req);const s=await customerSession(db,req.headers.cookie);if(!s)throw unauthorized();
  const csrf=req.headers['x-csrf-token'];
  if(typeof csrf!=='string'||!/^[a-f0-9]{64}$/.test(csrf)||!equal(csrf,mac(config.otpSecret,'csrf:'+s.token)))throw new HttpError(403,'CSRF_REJECTED','invalid CSRF token');
  await db.query('DELETE FROM customer_sessions WHERE token_hash=$1',[hash(s.token)]);
  reply.header('Set-Cookie',cookie('',0));return {authenticated:false};
 });
 app.get<{Querystring:{tab:'current'|'past';page?:string}}>('/api/v1/my-orders',{schema:{querystring:{type:'object',additionalProperties:false,required:['tab'],properties:{tab:{enum:['current','past']},page:{type:'string',pattern:'^[1-9][0-9]{0,3}$'}}}}},async(req)=>{
  const s=await customerSession(db,req.headers.cookie);if(!s)throw unauthorized();
  const past=['COMPLETED','EXPIRED','PAYMENT_FAILED','REFUNDED'];
  const page=Number(req.query.page??1);
  const rows=(await db.query<{order_id:string;status:OrderStatus;total_satang:number;created_at:Date}>(`SELECT id AS order_id,status,total_satang,created_at FROM orders WHERE email=$1 AND (status::text=ANY($2::text[]))=$3 ORDER BY created_at DESC,id DESC LIMIT 21 OFFSET $4`,[s.email,past,req.query.tab==='past',(page-1)*20])).rows;
  return {orders:rows.slice(0,20).map(r=>({...r,badge:customerBadge(r.status)})),page,has_more:rows.length>20};
 });
}
