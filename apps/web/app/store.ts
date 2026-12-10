import {translate,type Lang} from './i18n';
export type Product = {sku:string;slug:string;name:string;price_satang:number;stock:number|null;limits:{per_email:number|null;per_order:number|null}};
export type Method = 'PROMPTPAY'|'TRUEMONEY'|'CREDIT_CARD';
export type Line = {sku:string;quantity:number;name:string;unit_price_satang:number;line_total_satang:number};
export type Quote = {items:Line[];subtotal_satang:number;discount_satang:number;net_satang:number;fee_satang:number;total_satang:number;vat_satang:number};
export type Created = Quote & {order_id:string;status:string;expires_at:string};
export type StatusEvent = {seq:number;status:string;badge:string;created_at:string};
export type Order = Created & {badge:string;email:string;game_uid:string;paid_satang:number;refunded_satang:number;events:StatusEvent[];tracking_token:string;expires_in:number};
export const money=(n:number)=>'฿'+Math.floor(n/100).toLocaleString('th-TH')+'.'+String(n%100).padStart(2,'0');
export function validOrderId(s:string){
 const m=/^ORD-(\d{13})-(\d{3})$/.exec(s.trim().toUpperCase());
 return !!m && Number(m[1])%997===Number(m[2]);
}
export const validEmail=(s:string)=>/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.trim())&&s.trim().length<=254;
export const validUid=(s:string)=>/^[A-Za-z0-9_-]{3,32}$/.test(s);
export const limit=(p:Product)=>Math.min(100,p.stock??100,p.limits.per_order??100,p.limits.per_email??100);
export const labels:Record<string,string>={WAITING_PAYMENT:'รอชำระเงิน',IN_QUEUE:'อยู่ในคิว',IN_PROGRESS:'กำลังเติมเกม',COMPLETED:'เสร็จสิ้น',EXPIRED:'หมดอายุ',PAYMENT_FAILED:'ชำระเงินไม่สำเร็จ',FAILED:'เติมไม่สำเร็จ',REFUNDED:'คืนเงินแล้ว',UNDER_REVIEW:'กำลังตรวจสอบ'};
const errors:Record<string,string>={VOUCHER_NOT_FOUND:'ไม่พบโค้ดส่วนลด',VOUCHER_EXHAUSTED:'โค้ดหมดสิทธิ์แล้ว',VOUCHER_MIN_SPEND_NOT_MET:'ยอดไม่ถึงขั้นต่ำของโค้ด',OUT_OF_STOCK:'สินค้าไม่เพียงพอ กรุณาปรับจำนวน',PER_CUSTOMER_LIMIT:'เกินสิทธิ์ต่ออีเมล',PER_ORDER_LIMIT:'เกินจำนวนต่อออเดอร์',PRODUCT_NOT_FOUND:'สินค้าไม่พร้อมขาย',NOT_FOUND:'ไม่พบออเดอร์หรือข้อมูลไม่ตรงกัน',RATE_LIMITED:'ค้นหาบ่อยเกินไป กรุณารอสักครู่',VALIDATION_ERROR:'กรุณาตรวจข้อมูลที่กรอก'};
export class ApiError extends Error {constructor(public status:number, public code:string, public retryAfter:string|null){super(errors[code]??'ไม่สามารถดำเนินการได้ กรุณาลองใหม่');}}
export function message(e:unknown,lang:Lang='th'){return e instanceof ApiError?translate(lang,e.message)+(e.retryAfter?(lang==='en'?' (wait '+e.retryAfter+' seconds)':' (รอ '+e.retryAfter+' วินาที)'):''):translate(lang,'เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่');}
export async function json<T>(path:string,init:RequestInit={}):Promise<T>{
 const r=await fetch(path,{...init,cache:'no-store',signal:init.signal??AbortSignal.timeout(15000)});
 if(!r.ok){const b=await r.json().catch(()=>({}));throw new ApiError(r.status,b.code??'',r.headers.get('Retry-After'));}
 return r.json();
}
export const post=(data:unknown,headers:Record<string,string>={}):RequestInit=>({method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(data)});
