import Link from 'next/link';
import {loadProducts} from '../catalog';
import Storefront from '../components/Storefront';
import {LanguageLinks} from '../components/LanguageLinks';
import {localized,type Lang} from '../i18n';
export async function HomeView({lang,legacy=false}:{lang:Lang;legacy?:boolean}){
 const products=await loadProducts(),th=lang==='th',href=(path:string)=>localized(lang,path,legacy);
 return <div className="shell"><header className="top"><Link href={href('/')} className="brand"><span className="mark">IB</span> InBlack Top-Up</Link><nav><a href="#checkout">{th?'ตะกร้า':'Cart'}</a><Link href={href('/track')}>{th?'ติดตามออเดอร์':'Track order'}</Link><Link href={href('/my-orders')}>{th?'ออเดอร์ของฉัน':'My orders'}</Link><LanguageLinks lang={lang} path=""/></nav></header><main id="main-content" tabIndex={-1}>
 <section className="hero"><div><p className="eyebrow">INBLACK / GAME STORE</p><h1>{th?'เติมพลัง':'Power up'}<br/>{th?'ให้เกมของคุณ':'your game'}</h1><p>{th?'เลือกแพ็กเกจ เติมเกม และติดตามสถานะได้ในที่เดียว':'Choose a package, top up and track your order in one place.'}</p><a className="button" href="#catalog">{th?'เลือกสินค้า':'Choose products'}</a></div><div className="hero-art" aria-hidden="true">◆<span>01 / TOP UP</span></div></section>
 <Storefront initial={products}/></main><footer>InBlack Top-Up · Development demo · {th?'ไม่มีธุรกรรมเงินจริง':'No real payments'}</footer></div>;
}
