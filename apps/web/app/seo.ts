import type {Metadata} from 'next';
import type {Lang} from './i18n';
import type {Product} from './store';
export function siteOrigin(){
 const u=new URL(process.env.PUBLIC_SITE_URL??'http://localhost:8080');
 if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error('PUBLIC_SITE_URL must be an HTTP(S) origin');
 return u.origin;
}
export const absolute=(path:string)=>new URL(path,siteOrigin()).href;
export const canonical=(lang:Lang,path='')=>absolute('/'+lang+path);
export const alternatives=(lang:Lang,path='')=>({canonical:canonical(lang,path),languages:{th:canonical('th',path),en:canonical('en',path),'x-default':canonical('th',path)}});
export function homeMetadata(lang:Lang):Metadata{
 const title=lang==='th'?'InBlack Top-Up | ร้านเติมเกม':'InBlack Top-Up | Game Store';
 const description=lang==='th'?'เลือกแพ็กเกจเติมเกม ตรวจสอบราคาและติดตามออเดอร์ ระบบจำลอง':'Browse game top-ups, check prices and track orders in this development demo.';
 return {title,description,alternates:alternatives(lang),openGraph:{title,description,url:canonical(lang),locale:lang==='th'?'th_TH':'en_GB',alternateLocale:[lang==='th'?'en_GB':'th_TH'],type:'website'}};
}
export function productMetadata(lang:Lang,p:Product):Metadata{
 const title=p.name+' | InBlack Top-Up',description=lang==='th'?p.name+' · เติมเกมและตรวจสต็อกจริงในระบบจำลอง':p.name+' · Live stock and game top-up in the development demo.';
 const images=[{url:absolute('/og/'+encodeURIComponent(p.slug)),width:1200,height:630,alt:p.name}];
 return {title,description,alternates:alternatives(lang,'/products/'+p.slug),openGraph:{title,description,url:canonical(lang,'/products/'+p.slug),locale:lang==='th'?'th_TH':'en_GB',type:'website',images},twitter:{card:'summary_large_image',title,description,images}};
}
export const price=(n:number)=>Math.floor(n/100)+'.'+String(n%100).padStart(2,'0');
export function productJsonLd(lang:Lang,p:Product){
 return {'@context':'https://schema.org','@type':'Product',name:p.name,sku:p.sku,image:absolute('/og/'+encodeURIComponent(p.slug)),description:lang==='th'?'แพ็กเกจเติมเกม '+p.name:'Game top-up package '+p.name,offers:{'@type':'Offer',url:canonical(lang,'/products/'+p.slug),priceCurrency:'THB',price:price(p.price_satang),availability:p.stock===0?'https://schema.org/OutOfStock':'https://schema.org/InStock',itemCondition:'https://schema.org/NewCondition'}};
}
export const safeJson=(value:unknown)=>JSON.stringify(value).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
