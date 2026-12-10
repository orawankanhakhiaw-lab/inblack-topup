import type {Product} from './store';
export async function loadProducts():Promise<Product[]|null>{
 try{
  const r=await fetch(new URL('/api/v1/products',process.env.INTERNAL_API_URL||'http://localhost:8080'),{cache:'no-store',signal:AbortSignal.timeout(3500)});
  if(!r.ok)return null;
  const data=await r.json();
  return Array.isArray(data.items)?data.items:null;
 }catch{return null;}
}
