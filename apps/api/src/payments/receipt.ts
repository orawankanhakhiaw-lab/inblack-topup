import type {Pool} from 'pg';
import nodemailer from 'nodemailer';
import {orderTraceId} from '../http/trace.js';

export type ReceiptOrder={id:string;email:string;payment_method:string;subtotal_satang:number;discount_satang:number;net_satang:number;fee_satang:number;total_satang:number;vat_satang:number};
export type ReceiptItem={sku:string;name:string;quantity:number;unit_price_satang:number};
export const baht=(n:number)=>Math.floor(n/100)+'.'+String(n%100).padStart(2,'0');
// Single mailbox only: no display names, multiple recipients or injected headers.
export const validReceiptAddress=(s:string)=>/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(s)&&!/[\r\n]/.test(s);
export function receiptText(o:ReceiptOrder,items:ReceiptItem[]){
 return [
  'InBlack Top-Up — ใบเสร็จรับเงิน / Payment receipt (DEMO)',
  'Order / เลขออเดอร์: '+o.id,
  'Payment method / ช่องทาง: '+o.payment_method,
  ...items.map(i=>i.sku+' | '+i.name.replace(/[\r\n]/g,' ')+' x '+i.quantity+' = THB '+baht(i.unit_price_satang*i.quantity)),
  'Subtotal / ยอดสินค้า: THB '+baht(o.subtotal_satang),
  'Discount / ส่วนลด: THB '+baht(o.discount_satang),
  'Net / ยอดหลังส่วนลด: THB '+baht(o.net_satang),
  'Fee / ค่าธรรมเนียม: THB '+baht(o.fee_satang),
  'Total paid / ยอดชำระ: THB '+baht(o.total_satang),
  'VAT included / VAT รวมในยอดแล้ว: THB '+baht(o.vat_satang),
  'Demo only — not a tax invoice / เอกสารจำลอง ไม่ใช่ใบกำกับภาษี',
 ].join('\n');
}
type Send=(mail:{from:string;to:{address:string;name:string};subject:string;text:string;messageId:string})=>Promise<unknown>;
export async function sendReceiptOne(db:Pool,send:Send){
 // Lease longer than configured SMTP deadlines, and fence updates by attempt.
 const job=(await db.query<{order_id:string;attempts:number}>(`UPDATE receipt_jobs SET attempts=attempts+1,next_attempt_at=now()+interval '60 seconds'
 WHERE order_id=(SELECT order_id FROM receipt_jobs WHERE state='PENDING' AND next_attempt_at<=now() AND attempts<8
 ORDER BY next_attempt_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING order_id,attempts`)).rows[0];
 if(!job){
  await db.query("UPDATE receipt_jobs SET state='DEAD' WHERE state='PENDING' AND attempts>=8 AND next_attempt_at<=now()");
  return;
 }
 const o=(await db.query<ReceiptOrder>('SELECT id,email,payment_method,subtotal_satang,discount_satang,net_satang,fee_satang,total_satang,vat_satang FROM orders WHERE id=$1',[job.order_id])).rows[0];
 if(!o)return; // isolated tests may delete a completed order
 if(!validReceiptAddress(o.email)){
  await db.query("UPDATE receipt_jobs SET state='DEAD' WHERE order_id=$1 AND attempts=$2",[o.id,job.attempts]);return;
 }
 const items=(await db.query<ReceiptItem>('SELECT sku,name,quantity,unit_price_satang FROM order_items WHERE order_id=$1 ORDER BY sku',[o.id])).rows;
 try{
  await send({from:'InBlack Top-Up <receipt@inblack.test>',to:{address:o.email,name:''},subject:'InBlack payment receipt',text:receiptText(o,items),messageId:'<receipt-'+orderTraceId(o.id)+'@inblack.test>'});
 }catch{
  await db.query("UPDATE receipt_jobs SET state=CASE WHEN attempts>=8 THEN 'DEAD' ELSE 'PENDING' END,next_attempt_at=now()+($3::int*interval '1 second') WHERE order_id=$1 AND attempts=$2",[o.id,job.attempts,Math.min(300,2**job.attempts)]);
  return;
 }
 await db.query("UPDATE receipt_jobs SET state='SENT',sent_at=now() WHERE order_id=$1 AND attempts=$2",[o.id,job.attempts]);
}
export function startReceipts(db:Pool,host:string,port:number,log:{error:(obj:object,msg:string)=>void},guard:(fn:()=>Promise<void>)=>Promise<void>){
 const smtp=nodemailer.createTransport({host,port,secure:false,connectionTimeout:5000,greetingTimeout:5000,socketTimeout:5000});
 let pending:Promise<void>|undefined;
 const timer=setInterval(()=>{
  if(pending)return;
  pending=guard(()=>sendReceiptOne(db,mail=>smtp.sendMail(mail))).catch(err=>log.error({err},'receipt worker error')).finally(()=>{pending=undefined;});
 },1000);
 return async()=>{clearInterval(timer);await pending;smtp.close();};
}
