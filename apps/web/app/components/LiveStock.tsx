'use client';
import {useEffect,useState} from 'react';
import {json,type Product} from '../store';
export function LiveStock({product}:{product:Product}){
 const [stock,setStock]=useState(product.stock),[stale,setStale]=useState(false);
 useEffect(()=>{
  const ac=new AbortController();
  const refresh=()=>json<Product>('/api/v1/products/'+encodeURIComponent(product.slug),{signal:AbortSignal.any([ac.signal,AbortSignal.timeout(8000)])}).then(p=>{if(!ac.signal.aborted){setStock(p.stock);setStale(false);}}).catch(()=>{if(!ac.signal.aborted)setStale(true);});
  const t=setInterval(refresh,5000);return()=>{clearInterval(t);ac.abort();};
 },[product.slug]);
 return <p aria-live="polite">{stock===null?'สินค้าไม่จำกัด':'เหลือ '+stock+' ชิ้น'} · {stale?'ข้อมูลล่าสุดที่โหลดได้':'อัปเดตทุก 5 วินาที'}</p>;
}
