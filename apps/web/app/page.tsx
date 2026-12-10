export const dynamic = "force-dynamic";
type Product = {sku:string; slug:string; name:string; price_satang:number; stock:number|null;
 limits:{per_email:number|null;per_order:number|null}};
function isProduct(value:unknown): value is Product {
 if(!value || typeof value!=="object")return false;
 const p=value as Partial<Product>;
 return typeof p.sku==="string" && typeof p.slug==="string" && typeof p.name==="string" &&
  typeof p.price_satang==="number" && Number.isSafeInteger(p.price_satang) && p.price_satang>=0 &&
  (p.stock===null || (typeof p.stock==="number" && Number.isSafeInteger(p.stock) && p.stock>=0));
}
// Presentation only: integer satang remains canonical. No floating-point monetary calculation.
function formatSatang(satang:number) {
 return "฿"+Math.floor(satang/100).toLocaleString("th-TH")+"."+String(satang%100).padStart(2,"0");
}
async function loadProducts():Promise<Product[]|null>{
 try {
  const base=process.env.INTERNAL_API_URL || "http://localhost:8080";
  const res=await fetch(new URL("/api/v1/products",base),{cache:"no-store",signal:AbortSignal.timeout(3500)});
  if(!res.ok)return null;
  const body:unknown=await res.json();
  if(!body || typeof body!=="object" || !("items" in body) || !Array.isArray(body.items) || !body.items.every(isProduct))return null;
  return body.items;
 } catch { return null; }
}
export default async function Home(){
 const products=await loadProducts();
 return <main className="shell">
  <header className="top"><span className="brand"><span className="mark">IB</span> InBlack Top-Up</span><span className="tag">DEVELOPMENT</span></header>
  <section className="hero"><p className="eyebrow">GAME STORE · P0.5</p><h1>เติมเกม<br/>พร้อมออกผจญภัย</h1><p>แคตตาล็อกสินค้าจากระบบจริงของ InBlack</p></section>
  <section aria-labelledby="catalog"><div className="sectionHeading"><h2 id="catalog">สินค้าทั้งหมด</h2><span>{products===null?"API unavailable":products.length+" รายการ"}</span></div>
  {products===null ? <div role="alert" className="notice">ไม่สามารถโหลดสินค้าได้ในขณะนี้ กรุณารีเฟรชเพื่อทดลองใหม่</div> :
   products.length===0 ? <p className="notice">ยังไม่มีสินค้า</p> :
   <div className="products">{products.map(p=><article className="product" key={p.sku}><div className="productIcon" aria-hidden="true">✦</div><p className="sku">{p.sku}</p><h3>{p.name}</h3><div className="details"><strong>{formatSatang(p.price_satang)}</strong><span>{p.stock===null?"ไม่จำกัด":p.stock===0?"หมด":"เหลือ "+p.stock+" ชิ้น"}</span></div></article>)}</div>}
  </section><footer>ระบบทดสอบ · ยังไม่เปิดให้สั่งซื้อผ่านหน้าร้าน</footer>
 </main>;
}
