import Link from 'next/link';
import {headers} from 'next/headers';
export default async function NotFound(){
 const lang=(await headers()).get('x-ib-lang')==='en'?'en':'th';
 return <main className="shell" id="main-content" tabIndex={-1}><section className="panel"><h1>{lang==='th'?'ไม่พบหน้า':'Page not found'}</h1><p>{lang==='th'?'ไม่พบหน้าที่คุณต้องการ':'The requested page could not be found.'}</p><Link className="button" href={'/'+lang}>{lang==='th'?'กลับร้านค้า':'Back to store'}</Link></section></main>;
}
