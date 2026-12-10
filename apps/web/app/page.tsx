import Link from 'next/link';
import {loadProducts} from './catalog';
import Storefront from './components/Storefront';
export const dynamic='force-dynamic';
export default async function Home(){
 const products=await loadProducts();
 return <main className="shell"><header className="top"><Link href="/" className="brand"><span className="mark">IB</span> InBlack Top-Up</Link><nav><a href="#checkout">ตะกร้า</a><Link href="/track">ติดตามออเดอร์</Link><Link href="/my-orders">ออเดอร์ของฉัน</Link></nav></header>
 <section className="hero"><div><p className="eyebrow">INBLACK / GAME STORE</p><h1>เติมพลัง<br/>ให้เกมของคุณ</h1><p>เลือกแพ็กเกจ เติมเกม และติดตามสถานะได้ในที่เดียว</p><a className="button" href="#catalog">เลือกสินค้า</a></div><div className="hero-art" aria-hidden="true">◆<span>01 / TOP UP</span></div></section>
 <Storefront initial={products}/><footer>InBlack Top-Up · Development demo · ไม่มีธุรกรรมเงินจริง</footer></main>;
}
