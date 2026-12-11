import Link from 'next/link';
import {Tracking} from '../components/Tracking';
import MyOrders from '../components/MyOrders';
import {LanguageLinks} from '../components/LanguageLinks';
import {localized,type Lang} from '../i18n';
export function PrivateView({lang,legacy=false,kind}:{lang:Lang;legacy?:boolean;kind:'track'|'my-orders'}){
 const th=lang==='th',href=(path:string)=>localized(lang,path,legacy);
 return <div className="shell"><header className="top"><Link className="brand" href={href('/')}><span className="mark">IB</span> InBlack Top-Up</Link><nav><Link href={href('/')}>{th?'กลับร้านค้า':'Back to store'}</Link>{kind==='my-orders'&&<Link href={href('/track')}>{th?'ติดตามออเดอร์':'Track order'}</Link>}<LanguageLinks lang={lang} path={'/'+kind}/></nav></header><main id="main-content" tabIndex={-1}>{kind==='track'?<Tracking pageTitle/>:<MyOrders/>}</main></div>;
}
export const privateMetadata=(lang:Lang,kind:'track'|'my-orders')=>({title:(kind==='track'?(lang==='th'?'ติดตามออเดอร์':'Track order'):(lang==='th'?'ออเดอร์ของฉัน':'My orders'))+' | InBlack Top-Up',robots:{index:false,follow:false}});
