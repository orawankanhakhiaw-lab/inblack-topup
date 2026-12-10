import Link from 'next/link';
import {notFound} from 'next/navigation';
import {loadProducts} from '../../catalog';
import {LiveStock} from '../../components/LiveStock';
import {money} from '../../store';
export const dynamic='force-dynamic';
export default async function ProductPage({params}:{params:Promise<{slug:string}>}){
 const {slug}=await params;const products=await loadProducts();
 if(!products)return <main className="shell"><p role="alert">ไม่สามารถโหลดสินค้าได้</p><Link href="/">กลับร้านค้า</Link></main>;
 const p=products.find(x=>x.slug===slug);if(!p)notFound();
 return <main className="shell"><header className="top"><Link className="brand" href="/"><span className="mark">IB</span> InBlack Top-Up</Link><Link href="/">กลับร้านค้า</Link></header><article className="panel detail-page"><div className="productIcon" aria-hidden="true">◆</div><p className="sku">{p.sku}</p><h1>{p.name}</h1><p className="big-price">{money(p.price_satang)}</p><LiveStock product={p}/><p>จำกัดต่อออเดอร์: {p.limits.per_order??'ไม่จำกัด'} · ต่ออีเมล: {p.limits.per_email??'ไม่จำกัด'}</p><Link className="button" href="/#catalog">เลือกสินค้าที่ร้านค้า</Link></article></main>;
}
