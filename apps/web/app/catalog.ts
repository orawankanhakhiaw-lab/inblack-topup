import type {Product} from './store';
export async function loadProducts():Promise<Product[]|null>{
 try{
  const r=await fetch(new URL('/api/v1/products',process.env.INTERNAL_API_URL||'http://localhost:8080'),{cache:'no-store',signal:AbortSignal.timeout(3500)});
  if(!r.ok)return null;
  const data=await r.json();
  return Array.isArray(data.items)?data.items:null;
 }catch{return null;}
}

// Detail/OG need only one product. Keep price and stock fresh; do not cache HTML/nonces.
export async function loadProduct(slug:string):Promise<Product|null|undefined>{
 try{
  const r=await fetch(new URL('/api/v1/products/'+encodeURIComponent(slug),process.env.INTERNAL_API_URL||'http://localhost:8080'),{cache:'no-store',signal:AbortSignal.timeout(3500)});
  if(r.status===404)return undefined;
  if(!r.ok)return null;
  const value=await r.json();
  return value&&value.slug===slug?value:null;
 }catch{return null;}
}
