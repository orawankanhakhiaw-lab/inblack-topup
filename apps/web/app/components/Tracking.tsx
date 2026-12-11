'use client';
import {useLanguage} from './Language';
import {translate,localized,locale} from '../i18n';
import {useEffect,useState,useRef,type FormEvent} from 'react';
import {json,post,message,validOrderId,validEmail,money,labels,type Order,type StatusEvent} from '../store';

// SSE uses fetch to keep the bearer token out of the URL. Sequence advances only on complete frames.
export function Tracking({initialId='',initialEmail='',auto=false,sessionMode=false,pageTitle=false}:{initialId?:string;initialEmail?:string;auto?:boolean;sessionMode?:boolean;pageTitle?:boolean}){
 const {lang,legacy}=useLanguage(),t=(text:string)=>translate(lang,text);
 const [id,setId]=useState(initialId),[email,setEmail]=useState(initialEmail);
 const [order,setOrder]=useState<Order|null>(null),[events,setEvents]=useState<StatusEvent[]>([]);
 const [error,setError]=useState(''),[busy,setBusy]=useState(false),[connection,setConnection]=useState(''),[revision,setRevision]=useState(0);
 const request=useRef<AbortController|null>(null);
 async function lookup(oid:string,mail:string){
  request.current?.abort();setOrder(null);setEvents([]);setConnection('');setBusy(false);
  if(!validOrderId(oid)){setError(t("เลขออเดอร์หรือ checksum ไม่ถูกต้อง"));return;}
  if(!validEmail(mail)){setError(t("กรุณากรอกอีเมลที่ถูกต้อง"));return;}
  request.current?.abort();const ac=new AbortController();request.current=ac;
  setBusy(true);setError('');setOrder(null);setEvents([]);setConnection('');
  try{
   const result=await json<Order>('/api/v1/orders/track',{...post({order_id:oid.trim().toUpperCase(),email:mail.trim()}),signal:AbortSignal.any([ac.signal,AbortSignal.timeout(15000)])});
   if(!ac.signal.aborted){setOrder(result);setEvents(result.events);setRevision(n=>n+1);}
  }catch(e){if(!ac.signal.aborted)setError(message(e,lang));}
  finally{if(!ac.signal.aborted)setBusy(false);}
 }
 useEffect(()=>{if(sessionMode){
  const ac=new AbortController();request.current=ac;
  json<Order>('/api/v1/orders/'+encodeURIComponent(initialId),{signal:ac.signal}).then(r=>{if(!ac.signal.aborted){setOrder(r);setEvents(r.events);}}).catch(e=>{if(!ac.signal.aborted)setError(message(e,lang));});
 }else if(auto)void lookup(initialId,initialEmail);
 return()=>request.current?.abort();},[initialId,initialEmail,auto,sessionMode]);
 useEffect(()=>{
  if(!order)return;
  const ac=new AbortController();let cursor=order.events.at(-1)?.seq??0;
  const deadline=sessionMode?Infinity:Date.now()+order.expires_in*1000;
  let delay=1000;
  const headers=():Record<string,string>=>({'Last-Event-ID':String(cursor),...sessionMode?{}:{Authorization:'Bearer '+order.tracking_token}});
  const pause=(ms:number)=>new Promise<void>(resolve=>{const timer=setTimeout(done,ms);function done(){clearTimeout(timer);ac.signal.removeEventListener('abort',done);resolve();}ac.signal.addEventListener('abort',done,{once:true});});
  async function stream(){
   while(!ac.signal.aborted&&Date.now()<deadline){
    try{
     setConnection(t("กำลังเชื่อมต่อ…"));
     const r=await fetch('/api/v1/orders/'+encodeURIComponent(order!.order_id)+'/events',{headers:headers(),cache:'no-store',signal:ac.signal});
     if(r.status===404||r.status===401){setConnection(t("สิทธิ์หมดอายุ กรุณาค้นหาใหม่"));return;}
     if(!r.ok||!r.body)throw Error('stream unavailable');
     setConnection(t("เชื่อมต่อสด"));delay=1000;
     const reader=r.body.getReader(),decoder=new TextDecoder();let buffer='';
     try{
      while(!ac.signal.aborted){
       const {value,done}=await reader.read();if(done)break;
       buffer+=decoder.decode(value,{stream:true});
       let i:number;
       while((i=buffer.indexOf('\n\n'))>=0){
        const frame=buffer.slice(0,i);buffer=buffer.slice(i+2);
        const line=frame.split('\n').find(l=>l.startsWith('data:'));
        if(!line)continue;
        const e=JSON.parse(line.slice(5)) as StatusEvent;
        if(!Number.isSafeInteger(e.seq)||e.seq<=cursor)continue;
        if(e.seq!==cursor+1)throw Error('sequence gap');
        cursor=e.seq;setEvents(prev=>[...prev,e]);
       }
      }
     }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
    }catch{if(ac.signal.aborted)return;}
    if(!ac.signal.aborted){setConnection(t("การเชื่อมต่อขัดข้อง · กำลังเชื่อมต่อใหม่"));await pause(delay);delay=Math.min(delay*2,10000);}
   }
   if(!ac.signal.aborted)setConnection(t("สิทธิ์หมดอายุ กรุณาค้นหาใหม่"));
  }
  void stream();return()=>ac.abort();
 },[order,revision,sessionMode]);
 const badge=events.at(-1)?.badge??order?.badge;
 function submit(e:FormEvent){e.preventDefault();void lookup(id,email);}
 return <section className="panel tracking" aria-labelledby="tracking-title">
  {pageTitle?<h1 id="tracking-title">{t("ติดตามออเดอร์")}</h1>:<h2 id="tracking-title">{t("ติดตามออเดอร์")}</h2>}{!sessionMode&&<><p className="muted">{t("ใช้เลขออเดอร์และอีเมลเดียวกับที่สั่งซื้อ")}</p>
  <form onSubmit={submit} className="form-grid">
   <label>{t("เลขออเดอร์")}<input required value={id} onChange={e=>setId(e.target.value)} placeholder="ORD-XXXXXXXXXXXXX-CCC" aria-describedby="track-error"/></label>
   <label>{t("อีเมล")}<input required type="email" value={email} onChange={e=>setEmail(e.target.value)} aria-describedby="track-error"/></label>
   <button disabled={busy} type="submit">{busy?t("กำลังค้นหา…"):t("ค้นหาออเดอร์")}</button>
  </form></>}<p id="track-error" role="alert" className="error">{error}</p>
  {order&&<div className="order-view"><div className="sectionHeading"><strong className="order-id">{order.order_id}</strong><span className="badge" aria-live="polite" data-testid="order-status">{t(labels[badge??'']??badge??'')}</span></div>
   <p className="muted" aria-live="polite">{connection}</p><p>{order.email} · UID {order.game_uid} · {money(order.total_satang)}</p>
   <ol className="timeline" aria-label={t("ประวัติสถานะ")}>{events.map(e=><li key={e.seq}><strong>{t(labels[e.badge]??e.badge)}</strong><time dateTime={e.created_at}>{new Date(e.created_at).toLocaleString(locale(lang))}</time></li>)}</ol>
  </div>}
 </section>;
}
