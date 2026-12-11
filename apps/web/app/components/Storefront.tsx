'use client';
import {useLanguage} from './Language';
import {translate,localized,locale} from '../i18n';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import Link from 'next/link';
import {Tracking} from './Tracking';
import {json,post,money,message,validEmail,validUid,limit,ApiError,type Product,type Quote,type Method,type Created} from '../store';
export default function Storefront({initial}:{initial:Product[]|null}){
 const {lang,legacy}=useLanguage(),t=(text:string)=>translate(lang,text);
 const [products,setProducts]=useState(initial),[cart,setCart]=useState<Record<string,number>>({});
 const [voucher,setVoucher]=useState(''),[method,setMethod]=useState<Method>('PROMPTPAY'),[email,setEmail]=useState(''),[uid,setUid]=useState('');
 const [quoteRevision,setQuoteRevision]=useState(0);
 const [quote,setQuote]=useState<{key:string;value:Quote}|null>(null),[qError,setQError]=useState(''),[error,setError]=useState('');
 const [attempt,setAttempt]=useState<{key:string;body:string}|null>(null),[busy,setBusy]=useState(false),[created,setCreated]=useState<Created|null>(null);
 const [payment,setPayment]=useState(''),[paying,setPaying]=useState(false),[mode,setMode]=useState('success'),[now,setNow]=useState(0);
 const locked=!!attempt||!!created;
 const submitLock=useRef(false),payLock=useRef(false);
 const items=Object.entries(cart).filter(([,quantity])=>quantity>0).map(([sku,quantity])=>({sku,quantity}));
 const payload={items,payment_method:method,...(voucher.trim()?{voucher_code:voucher.trim().toUpperCase()}:{})};
 const quoteKey=JSON.stringify(payload);
 const current=quote?.key===quoteKey?quote.value:null;
 useEffect(()=>{
  const ac=new AbortController();
  const refresh=()=>json<{items:Product[]}>('/api/v1/products',{signal:AbortSignal.any([ac.signal,AbortSignal.timeout(8000)])}).then(x=>{if(!ac.signal.aborted)setProducts(x.items);}).catch(()=>{});
  void refresh();const timer=setInterval(refresh,5000);
  return()=>{ac.abort();clearInterval(timer);};
 },[]);
 useEffect(()=>{
  if(!items.length||locked)return;
  const ac=new AbortController();
  const timer=setTimeout(async()=>{
   setQError('');
   try{const value=await json<Quote>('/api/v1/orders/quote',{...post(JSON.parse(quoteKey)),signal:AbortSignal.any([ac.signal,AbortSignal.timeout(10000)])});if(!ac.signal.aborted)setQuote({key:quoteKey,value});}
   catch(e){if(!ac.signal.aborted){setQuote(null);setQError(message(e,lang));}}
  },250);
  return()=>{clearTimeout(timer);ac.abort();};
 },[quoteKey,locked,items.length,quoteRevision]);
 useEffect(()=>{if(!attempt||created)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[attempt,created]);
 useEffect(()=>{if(!created)return;const t=setInterval(()=>setNow(Date.now()),1000);setNow(Date.now());return()=>clearInterval(t);},[created]);
 function change(p:Product,n:number){if(locked)return;setCart(old=>({...old,[p.sku]:Math.min(Math.max(0,n),limit(p))}));setQuote(null);setQError('');}
 async function submit(e:FormEvent){
  e.preventDefault();if(submitLock.current||created)return;
  if(!attempt&&(!current||!validEmail(email)||!validUid(uid))){setError(t("ตรวจสอบอีเมล, Game UID และราคาก่อนสั่งซื้อ"));return;}
  const next=attempt??{key:crypto.randomUUID(),body:JSON.stringify({...payload,email:email.trim(),game_uid:uid})};
  setAttempt(next);submitLock.current=true;setBusy(true);setError('');
  try{
   const result=await json<Created>('/api/v1/orders',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':next.key},body:next.body});
   setCreated(result);
  }catch(e){
   if(e instanceof ApiError&&e.status>=400&&e.status<500){setAttempt(null);setError(message(e,lang));setQuote(null);}
   else setError(t("ยังไม่ทราบผลการสร้างออเดอร์ กรุณากดส่งคำขอเดิมซ้ำ ห้ามสร้างใหม่หรือรีเฟรช"));
  }finally{setBusy(false);submitLock.current=false;}
 }
 async function pay(){
  if(!created||payLock.current||payment||Date.now()>=Date.parse(created.expires_at))return;
  payLock.current=true;setPaying(true);
  try{await json('/mock-pay/checkout',{method:'POST',body:new URLSearchParams({order_id:created.order_id,amount_satang:String(created.total_satang),mode})});setPayment(t("ส่งคำขอชำระเงินจำลองแล้ว รอสถานะจากระบบ"));}
  catch{setPayment(t("ไม่ทราบผลการส่งคำขอชำระเงิน กรุณาตรวจสถานะก่อนดำเนินการต่อ"));}
  finally{setPaying(false);payLock.current=false;}
 }
 const expired=created&&now>0&&now>=Date.parse(created.expires_at);
 return <>
 <section aria-labelledby="catalog"><div className="sectionHeading"><h2 id="catalog">{t("เลือกสินค้า")}</h2><span className="muted">{products?.length??0} {t("รายการ · สต็อกอัปเดตทุก 5 วินาที")}</span></div>
 {products===null?<p role="alert" className="panel">{t("ไม่สามารถโหลดสินค้าได้ กำลังลองใหม่")}</p>:products.length===0?<p className="panel">{t("ยังไม่มีสินค้า")}</p>:
 <div className="products">{products.map(p=><article className="product" key={p.sku}><div className={'productIcon '+(p.stock!==null?'limited':'')} aria-hidden="true">{p.sku.includes('DIAMOND')?'◆':p.stock!==null?'✦':'▰'}</div>
 <p className="sku">{p.sku}</p><h3><Link href={localized(lang,'/products/'+p.slug,legacy)}>{p.name}</Link></h3><div className="details"><strong>{money(p.price_satang)}</strong><span>{p.stock===null?t("ไม่จำกัด"):p.stock===0?t("หมด"):t("เหลือ ")+p.stock+t(" ชิ้น")}</span></div>
 <button type="button" disabled={locked||(cart[p.sku]??0)>=limit(p)} onClick={()=>change(p,(cart[p.sku]??0)+1)} aria-label={t("เพิ่มลงตะกร้า")+" "+p.name}>{t("เพิ่มลงตะกร้า")}</button></article>)}</div>}
 </section>
 <section id="checkout" className="checkout" aria-label={t("ตะกร้าและชำระเงิน")}>
 <div className="panel"><h2>{t("ตะกร้า")} <span className="muted">({items.reduce((n,x)=>n+x.quantity,0)})</span></h2>
 {!items.length?<p className="muted">{t("เลือกสินค้าที่ต้องการด้านบนเพื่อเริ่มสั่งซื้อ")}</p>:items.map(i=>{const p=products?.find(p=>p.sku===i.sku);return <div className="cart-line" key={i.sku}><div><strong>{p?.name??i.sku}</strong><p className="muted">{i.sku}</p></div><div className="quantity"><button type="button" disabled={locked} aria-label={t("ลด ")+i.sku} onClick={()=>{setCart(old=>({...old,[i.sku]:Math.max(0,i.quantity-1)}));setQuote(null);setQError('');}}>−</button><output aria-label={t("จำนวน ")+i.sku}>{i.quantity}</output><button type="button" disabled={locked||!p||i.quantity>=limit(p)} aria-label={t("เพิ่ม ")+i.sku} onClick={()=>p&&change(p,i.quantity+1)}>+</button></div></div>;})}
 <form onSubmit={submit} className="form-grid">
 <fieldset disabled={locked}><legend>{t("ข้อมูลผู้รับสินค้า")}</legend><label>Game UID<input required value={uid} onChange={e=>setUid(e.target.value)} pattern="[A-Za-z0-9_\-]{3,32}" aria-describedby="uid-help" autoComplete="off"/></label><small id="uid-help">{t("3–32 ตัวอักษร: A–Z, a–z, 0–9, _ หรือ -")}</small>
 <label>{t("อีเมล")}<input required type="email" maxLength={254} value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email" aria-describedby="checkout-error"/></label>
 <label>{t("โค้ดส่วนลด (ถ้ามี)")}<input value={voucher} maxLength={32} onChange={e=>{setVoucher(e.target.value);setQuote(null);setQError('');setQuoteRevision(n=>n+1);}} placeholder="SAVE10 / FLAT20" aria-describedby="quote-error"/></label>
 <label>{t("ช่องทางชำระเงิน")}<select value={method} onChange={e=>{setMethod(e.target.value as Method);setQuote(null);setQError('');setQuoteRevision(n=>n+1);}}><option value="PROMPTPAY">PromptPay</option><option value="TRUEMONEY">TrueMoney</option><option value="CREDIT_CARD">Credit Card</option></select></label></fieldset>
 <button type="submit" disabled={busy||!!created||(!attempt&&!current)}>{busy?t("กำลังสร้างออเดอร์…"):attempt&&!created?t("ส่งคำขอเดิมซ้ำ"):t("ยืนยันสั่งซื้อ")}</button><p id="checkout-error" className="error" role="alert">{error}</p>
 </form></div>
 <aside className="panel summary"><h2>{t("สรุปยอดชำระ")}</h2><p className="muted">{t("ยอดจริงคำนวณโดย Backend ทุกสตางค์")}</p>
 {created||current?<dl>{[[t("ยอดสินค้า"),(created??current)!.subtotal_satang],[t("ส่วนลด"),(created??current)!.discount_satang],[t("ยอดหลังส่วนลด"),(created??current)!.net_satang],[t("ค่าธรรมเนียม"),(created??current)!.fee_satang],[t("VAT (รวมแล้ว)"),(created??current)!.vat_satang],[t("ยอดชำระ"),(created??current)!.total_satang]].map(([label,value])=><div key={label}><dt>{label}</dt><dd data-testid={label===t("ยอดชำระ")?'total':undefined}>{money(value as number)}</dd></div>)}</dl>:<p aria-live="polite">{items.length?(qError?t("ยังไม่สามารถคำนวณราคา"):t("กำลังคำนวณราคา…")):t("ยังไม่มีรายการ")}</p>}
 <p id="quote-error" className="error" role="alert">{qError}</p>{qError&&!locked&&<button type="button" onClick={()=>setQuoteRevision(n=>n+1)}>{t("คำนวณราคาใหม่")}</button>}
 {created&&<div className="payment"><h3>{t("สร้างออเดอร์สำเร็จ")}</h3><p className="order-id">{created.order_id}</p><p>{t("หมดอายุ: ")}{new Date(created.expires_at).toLocaleString(locale(lang))}</p><p className="notice">{t("ระบบจำลองเท่านั้น ไม่มีการชำระเงินจริง")}</p>
 <label>{t("ผลการชำระจำลอง")}<select value={mode} disabled={paying||!!payment||!!expired} onChange={e=>setMode(e.target.value)}><option value="success">{t("จ่ายสำเร็จ")}</option><option value="failed">{t("จ่ายไม่สำเร็จ")}</option><option value="duplicate">{t("Webhook ซ้ำ")}</option><option value="delayed">{t("ล่าช้า 60 วินาที")}</option><option value="wrong_amount">{t("ยอดไม่ตรง")}</option></select></label>
 <button type="button" disabled={paying||!!payment||!!expired} onClick={pay}>{paying?t("กำลังส่ง…"):t("จำลองชำระเงิน")}</button><p role="status">{expired&&!payment?t("ออเดอร์หมดเวลาชำระ"):payment}</p></div>}
 </aside></section>
 {created&&<Tracking key={created.order_id} initialId={created.order_id} initialEmail={email} auto/>}
 </>;
}
