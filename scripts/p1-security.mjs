// Non-destructive local smoke test. Canary is synthetic, no real credentials or customer data.
import assert from 'node:assert/strict';
const base=process.env.P0_TEST_BASE_URL??'http://localhost:8080';
assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname));
const canary='P1_SECURITY_CANARY_20261210';
async function check(path,init,expected){
 const r=await fetch(base+path,{...init,signal:AbortSignal.timeout(15000)});
 if(expected!==undefined)assert.equal(r.status,expected,path);
 assert.equal(r.headers.get('x-content-type-options'),'nosniff',path);
 assert.equal(r.headers.get('x-frame-options'),'DENY',path);
 assert.equal(r.headers.get('referrer-policy'),'no-referrer',path);
 assert.match(r.headers.get('permissions-policy')??'',/camera=\(\)/);
 assert.ok(!r.headers.has('x-powered-by'));
 assert.ok(!/nginx\//i.test(r.headers.get('server')??''));
 const csp=r.headers.get('content-security-policy')??'';
 assert.match(csp,/frame-ancestors 'none'/);
 assert.ok(!csp.includes("'unsafe-inline'"));
 return {r,csp,html:await r.text()};
}
const a=await check('/',{},200),b=await check('/',{},200);
const nonce=x=>x.csp.match(/'nonce-([^']+)'/)?.[1];
assert.ok(nonce(a)&&nonce(b)&&nonce(a)!==nonce(b));
assert.ok(a.html.includes('nonce="'+nonce(a)+'"'));
assert.match(a.r.headers.get('cache-control')??'',/no-store/);
assert.ok(!a.csp.includes("'unsafe-eval'"));
await check('/products/diamond-1000',{},200);
const track=await check('/track',{},200);assert.match(track.html,/noindex, nofollow/);
await check('/missing-page-'+canary,{},404);
console.log('PASS CSP unique nonce, no unsafe-inline/eval, no-store, track noindex, headers on page and 404');
await check('/api/v1/products',{},200);
const invalid=await check('/api/v1/orders?email='+canary,{method:'POST',headers:{'content-type':'application/json','x-request-id':canary,authorization:'Bearer '+canary,'idempotency-key':canary},body:'{"email":'+canary+'}'},400);
assert.ok(!invalid.html.includes(canary));
assert.ok(!invalid.r.headers.get('x-request-id')?.includes(canary));
assert.equal(invalid.r.headers.get('cache-control'),'no-store');
const missing=await check('/api/v1/orders/'+canary+'?token='+canary,{headers:{authorization:'Bearer '+canary}},404);
assert.ok(!missing.html.includes(canary));
await check('/mock-pay/checkout',{},403);
console.log('PASS API & proxy error headers, safe problem response, request ID, mock checkout GET denied');
console.log('ALL SECURITY HTTP CHECKS PASSED');
