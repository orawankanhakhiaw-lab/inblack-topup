import Link from 'next/link';
import {notFound} from 'next/navigation';
import {headers} from 'next/headers';
import {cache} from 'react';
import {loadProducts} from '../catalog';
import {LiveStock} from '../components/LiveStock';
import {LanguageLinks} from '../components/LanguageLinks';
import {money} from '../store';
import {localized,type Lang} from '../i18n';
import {productMetadata,productJsonLd,safeJson} from '../seo';
const findProduct=cache(async(slug:string)=>{const products=await loadProducts();return products===null?null:products.find(p=>p.slug===slug);});
export async function detailMetadata(lang:Lang,slug:string){
 const p=await findProduct(slug);
 if(p===undefined)notFound();
 if(!p)return {title:'InBlack Top-Up',robots:{index:false,follow:false}};
 return productMetadata(lang,p);
}
export async function ProductView({lang,slug,legacy=false}:{lang:Lang;slug:string;legacy?:boolean}){
 const p=await findProduct(slug),th=lang==='th',home=localized(lang,'/',legacy);
 if(p===undefined)notFound();
 if(!p)return <main className="shell" id="main-content" tabIndex={-1}><p role="alert">{th?'ไม่สามารถโหลดสินค้าได้':'Could not load product'}</p><Link href={home}>{th?'กลับร้านค้า':'Back to store'}</Link></main>;
 const nonce=(await headers()).get('x-nonce')??undefined;
 return <div className="shell"><script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{__html:safeJson(productJsonLd(lang,p))}}/><header className="top"><Link className="brand" href={home}><span className="mark">IB</span> InBlack Top-Up</Link><nav><Link href={home}>{th?'กลับร้านค้า':'Back to store'}</Link><LanguageLinks lang={lang} path={'/products/'+p.slug}/></nav></header><main id="main-content" tabIndex={-1}><article className="panel detail-page"><div className="productIcon" aria-hidden="true">◆</div><p className="sku">{p.sku}</p><h1>{p.name}</h1><p className="big-price">{money(p.price_satang)}</p><LiveStock product={p}/><p>{th?'จำกัดต่อออเดอร์: ':'Per order: '}{p.limits.per_order??(th?'ไม่จำกัด':'Unlimited')} · {th?'ต่ออีเมล: ':'Per email: '}{p.limits.per_email??(th?'ไม่จำกัด':'Unlimited')}</p><Link className="button" href={home+'#catalog'}>{th?'เลือกสินค้าที่ร้านค้า':'Choose products in store'}</Link></article></main></div>;
}
