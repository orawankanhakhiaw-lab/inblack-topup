'use client';
import {useEffect,useState,type FormEvent} from 'react';
import {ApiError,json,post,message,labels,money,validEmail} from '../store';
import {Tracking} from './Tracking';
type Session={email:string;expires_at:string;csrf_token:string};
type Summary={order_id:string;badge:string;total_satang:number;created_at:string};
type List={orders:Summary[];page:number;has_more:boolean};
export default function MyOrders(){
 const [session,setSession]=useState<Session|null>(null),[loading,setLoading]=useState(true);
 const [email,setEmail]=useState(''),[code,setCode]=useState(''),[sent,setSent]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [tab,setTab]=useState<'current'|'past'>('current'),[page,setPage]=useState(1),[list,setList]=useState<List|null>(null),[selected,setSelected]=useState('');
 useEffect(()=>{const ac=new AbortController();json<Session>('/api/v1/auth/session',{signal:ac.signal}).then(setSession).catch(e=>{if(!ac.signal.aborted&&!(e instanceof ApiError&&e.status===401))setError(message(e));}).finally(()=>{if(!ac.signal.aborted)setLoading(false);});return()=>ac.abort();},[]);
 useEffect(()=>{
  if(!session)return;
  const ac=new AbortController();
  async function refresh(){try{const r=await json<List>('/api/v1/my-orders?tab='+tab+'&page='+page,{signal:AbortSignal.any([ac.signal,AbortSignal.timeout(10000)])});if(!ac.signal.aborted)setList(r);}catch(e){if(ac.signal.aborted)return;if(e instanceof ApiError&&e.status===401){setSession(null);setList(null);setSelected('');setSent(false);}else setError(message(e));}}
  setList(null);void refresh();const timer=setInterval(refresh,3000);return()=>{ac.abort();clearInterval(timer);};
 },[session,tab,page]);
 async function send(){if(!validEmail(email)){setError('กรุณากรอกอีเมลที่ถูกต้อง');return;}setBusy(true);setError('');try{await json('/api/v1/auth/otp/request',post({email}));setSent(true);setCode('');}catch(e){setError(message(e));}finally{setBusy(false);}}
 async function verify(e:FormEvent){e.preventDefault();if(!sent){await send();return;}setBusy(true);setError('');try{await json('/api/v1/auth/otp/verify',post({email,code}));setCode('');setSession(await json<Session>('/api/v1/auth/session'));setTab('current');setPage(1);}catch(e){setError(e instanceof ApiError&&e.code==='OTP_INVALID'?'รหัสไม่ถูกต้องหรือหมดอายุ':message(e));}finally{setBusy(false);}}
 async function logout(){if(!session)return;setBusy(true);setError('');try{await json('/api/v1/auth/logout',post({}, {'X-CSRF-Token':session.csrf_token}));setSession(null);setList(null);setSelected('');setEmail('');setCode('');setSent(false);}catch(e){setError(message(e));}finally{setBusy(false);}}
 return <section className="panel"><h1>ออเดอร์ของฉัน</h1><p className="error" id="my-error" role="alert">{error}</p>
 {loading?<p role="status">กำลังโหลด…</p>:!session?<form className="form-grid" onSubmit={verify}>
 <p>เข้าสู่ระบบด้วยรหัส OTP ที่ส่งไปยังอีเมลของคุณ</p>
 <label>อีเมล<input type="email" autoComplete="email" required value={email} disabled={sent||busy} onChange={e=>setEmail(e.target.value)} aria-describedby="my-error"/></label>
 {sent&&<label>รหัส OTP 6 หลัก<input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={e=>setCode(e.target.value)} aria-describedby="my-error"/></label>}
 <button disabled={busy} type="submit">{busy?'กำลังดำเนินการ…':sent?'ยืนยันรหัส OTP':'ส่งรหัส OTP'}</button>
 {sent&&<><button disabled={busy} type="button" onClick={()=>void send()}>ส่งรหัสใหม่</button><button disabled={busy} type="button" onClick={()=>{setSent(false);setCode('');setError('');}}>เปลี่ยนอีเมล</button><p className="muted">รหัสใช้ได้ 5 นาที · ส่งใหม่ได้หลัง 60 วินาที</p></>}
 </form>:<>
 <div className="sectionHeading"><p className="order-id">{session.email}</p><button disabled={busy} onClick={()=>void logout()}>ออกจากระบบ</button></div>
 <div className="sectionHeading" aria-label="กลุ่มออเดอร์"><button aria-pressed={tab==='current'} onClick={()=>{setTab('current');setPage(1);setSelected('');}}>ปัจจุบัน</button><button aria-pressed={tab==='past'} onClick={()=>{setTab('past');setPage(1);setSelected('');}}>ที่ผ่านมา</button></div>
 {!list?<p role="status">กำลังโหลดออเดอร์…</p>:list.orders.length===0?<p>ไม่มีออเดอร์ในกลุ่มนี้</p>:<ul className="my-orders">{list.orders.map(o=><li key={o.order_id}><strong className="order-id">{o.order_id}</strong><p>{labels[o.badge]??o.badge} · {money(o.total_satang)}</p><button onClick={()=>setSelected(o.order_id)}>ดูรายละเอียด</button></li>)}</ul>}
 <div className="sectionHeading"><button disabled={page===1} onClick={()=>{setPage(n=>n-1);setSelected('');}}>ก่อนหน้า</button><span>หน้า {page}</span><button disabled={!list?.has_more} onClick={()=>{setPage(n=>n+1);setSelected('');}}>ถัดไป</button></div>
 {selected&&<Tracking key={selected} initialId={selected} sessionMode/>}
 </>}
 </section>;
}
