import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.P0_TEST_BASE_URL??'http://localhost:8080').origin;
const origin=new URL(process.env.PUBLIC_SITE_URL??base).origin;
async function html(path,headers={}){
 const r=await fetch(base+path,{headers:{'User-Agent':'Googlebot',...headers}});
 assert.equal(r.status,200,path);return {body:await r.text(),headers:r.headers};
}
const products=(await (await fetch(base+'/api/v1/products')).json()).items;
assert.ok(products.length>=4);
const product=products.find(p=>p.sku==='DIAMOND-1000');assert.ok(product);
const path='/products/'+product.slug;
const first=await html('/en',{'x-ib-lang':'th','x-ib-legacy':'1'}),second=await html('/en');
assert.match(first.body,/<html[^>]*lang="en"/);assert.match(first.body,/Power up/);
assert.notEqual(first.headers.get('content-security-policy'),second.headers.get('content-security-policy'));
assert.match(first.headers.get('cache-control'),/no-store/);
for(const [route,lang,canonical] of [['/','th','/th'],['/th','th','/th'],['/en','en','/en'],[path,'th','/th'+path],['/th'+path,'th','/th'+path],['/en'+path,'en','/en'+path]]){
 const {body}=await html(route);
 assert.ok(body.includes('lang="'+lang+'"'),route);
 assert.ok(body.includes('rel="canonical" href="'+origin+canonical+'"'),route);
 const suffix=route.includes('/products/')?path:'';
 for(const l of ['th','en','x-default'])assert.ok(body.includes('hrefLang="'+l+'" href="'+origin+'/'+(l==='x-default'?'th':l)+suffix+'"'),route+' '+l);
 if(suffix){
  const match=body.match(/<script[^>]*type="application\/ld\+json"[^>]*>(.*?)<\/script>/s);assert.ok(match,route);
  const data=JSON.parse(match[1]);assert.equal(data['@type'],'Product');assert.equal(data.sku,product.sku);assert.equal(data.offers['@type'],'Offer');assert.equal(data.offers.priceCurrency,'THB');assert.equal(Math.round(Number(data.offers.price)*100),product.price_satang);assert.equal(data.offers.availability,'https://schema.org/'+(product.stock===0?'OutOfStock':'InStock'));
  assert.ok(body.includes('property="og:image" content="'+origin+'/og/'+product.slug+'"'));
 }
}
console.log('PASS Thai/English, legacy aliases, canonical/hreflang, live Product/Offer JSON-LD and nonce CSP');
const og=await fetch(base+'/og/'+product.slug);assert.equal(og.status,200);assert.match(og.headers.get('content-type'),/image\/png/);
const png=Buffer.from(await og.arrayBuffer());assert.equal(png.subarray(1,4).toString(),'PNG');assert.equal(png.readUInt32BE(16),1200);assert.equal(png.readUInt32BE(20),630);
assert.equal((await fetch(base+'/og/unknown-slug')).status,404);
for(const prefix of ['','/th','/en'])for(const suffix of ['/track','/my-orders']){
 const {body}=await html(prefix+suffix);assert.match(body,/name="robots" content="noindex, nofollow"/);
}
const robots=(await html('/robots.txt')).body,sitemap=(await html('/sitemap.xml')).body;
for(const p of ['/track','/my-orders','/admin','/th/track','/en/track','/th/my-orders','/en/my-orders'])assert.ok(robots.includes('Disallow: '+p));
assert.ok(robots.includes('Sitemap: '+origin+'/sitemap.xml'));
for(const lang of ['th','en'])for(const p of ['',...products.map(p=>'/products/'+p.slug)])assert.ok(sitemap.includes('<loc>'+origin+'/'+lang+p+'</loc>'));
assert.doesNotMatch(sitemap,/\/track|\/my-orders|\/admin|\/api\//);assert.match(sitemap,/hreflang="en"/);
assert.equal((await fetch(base+'/fr',{headers:{'User-Agent':'Googlebot'}})).status,404);
assert.equal((await fetch(base+'/en/products/unknown-slug',{headers:{'User-Agent':'Googlebot'}})).status,404);
console.log('PASS dynamic OG 1200x630, sitemap, robots, private noindex, unknown routes');
const browser=await chromium.launch({headless:true,...(process.env.P1_CHROMIUM_PATH?{executablePath:process.env.P1_CHROMIUM_PATH,args:['--no-sandbox']}:{})});
try{
 const page=await browser.newPage({viewport:{width:320,height:850}});const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{window.__violations=[];document.addEventListener('securitypolicyviolation',e=>window.__violations.push(e.violatedDirective));});
 async function mobile(){assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'320px overflow');assert.deepEqual(await page.evaluate(()=>window.__violations),[]);}
 await page.goto(base+'/en');await page.getByRole('heading',{name:'Choose products'}).waitFor();await page.getByRole('button',{name:'Add to cart '+product.name,exact:true}).click();
 const expected=await (await fetch(base+'/api/v1/orders/quote',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({items:[{sku:product.sku,quantity:1}],payment_method:'PROMPTPAY'})})).json();
 await page.waitForFunction(n=>document.querySelector('[data-testid=total]')?.textContent==='฿'+Math.floor(n/100).toLocaleString('th-TH')+'.'+String(n%100).padStart(2,'0'),expected.total_satang);
 await mobile();
 await page.getByRole('link',{name:product.name,exact:true}).click();await page.waitForURL(base+'/en'+path);await page.getByRole('heading',{name:product.name,exact:true,level:1}).waitFor();assert.equal(new URL(page.url()).pathname,'/en'+path);await mobile();
 await page.getByRole('link',{name:'ไทย',exact:true}).click();await page.getByRole('link',{name:'กลับร้านค้า'}).waitFor();assert.equal(new URL(page.url()).pathname,'/th'+path);assert.equal(await page.locator('html').getAttribute('lang'),'th');await mobile();
 await page.goto(base+'/en/track');await page.getByRole('button',{name:'Find order'}).waitFor();await mobile();
 await page.goto(base+'/en/my-orders');await page.getByRole('button',{name:'Send OTP'}).waitFor();await mobile();assert.deepEqual(errors,[]);
 console.log('PASS Playwright English checkout quote, language switch, private forms, 320px and CSP');
}finally{await browser.close();}
console.log('ALL SEO AND LOCALIZATION CHECKS PASSED');
