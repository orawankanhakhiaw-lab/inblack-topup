import {ImageResponse} from 'next/og';
import {loadProducts} from '../../catalog';
import {price} from '../../seo';
export const dynamic='force-dynamic';
export async function GET(_request:Request,{params}:{params:Promise<{slug:string}>}){
 const {slug}=await params,products=await loadProducts(),p=products?.find(x=>x.slug===slug);
 if(!products)return new Response('Catalog unavailable',{status:503});
 if(!p)return new Response('Not found',{status:404});
 return new ImageResponse(<div style={{display:'flex',flexDirection:'column',justifyContent:'center',width:'100%',height:'100%',background:'#183a29',color:'#fff',padding:72}}>
  <div style={{display:'flex',fontSize:32,color:'#bde75b'}}>INBLACK / GAME STORE</div>
  <div style={{display:'flex',fontSize:68,fontWeight:700,marginTop:30}}>{p.name}</div>
  <div style={{display:'flex',fontSize:32,marginTop:24}}>{p.sku}</div>
  <div style={{display:'flex',fontSize:58,marginTop:30,color:'#bde75b'}}>THB {price(p.price_satang)}</div>
  <div style={{display:'flex',fontSize:22,marginTop:42}}>Development demo · No real payments</div>
 </div>,{width:1200,height:630,headers:{'Cache-Control':'public, max-age=60'}});
}
