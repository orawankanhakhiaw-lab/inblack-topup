'use client';
import {useLanguage} from './Language';
import {translate,localized,locale} from '../i18n';
import {useEffect,useState} from 'react';
import {json,type Product} from '../store';
export function LiveStock({product}:{product:Product}){
 const {lang,legacy}=useLanguage(),t=(text:string)=>translate(lang,text);
 const [stock,setStock]=useState(product.stock),[stale,setStale]=useState(false);
 useEffect(()=>{
  const ac=new AbortController();
  const refresh=()=>json<Product>('/api/v1/products/'+encodeURIComponent(product.slug),{signal:AbortSignal.any([ac.signal,AbortSignal.timeout(8000)])}).then(p=>{if(!ac.signal.aborted){setStock(p.stock);setStale(false);}}).catch(()=>{if(!ac.signal.aborted)setStale(true);});
  const t=setInterval(refresh,5000);return()=>{clearInterval(t);ac.abort();};
 },[product.slug]);
 return <p aria-live="polite">{stock===null?t("สินค้าไม่จำกัด"):t("เหลือ ")+stock+t(" ชิ้น")} · {stale?t("ข้อมูลล่าสุดที่โหลดได้"):t("อัปเดตทุก 5 วินาที")}</p>;
}
