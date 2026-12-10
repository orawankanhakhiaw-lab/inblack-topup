import {randomBytes} from 'node:crypto';
import {NextResponse,type NextRequest} from 'next/server';

// Fresh nonce for each rendered document. Next uses request CSP to nonce its bootstrap scripts.
export function proxy(request:NextRequest){
 const nonce=randomBytes(24).toString('base64');
 const csp=[
  "default-src 'self'",
  "script-src 'self' 'nonce-"+nonce+"' 'strict-dynamic'"+(process.env.NODE_ENV==='development'?" 'unsafe-eval'":""),
  "style-src 'self' 'nonce-"+nonce+"'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'"+(process.env.NODE_ENV==='development'?" ws: wss:":""),
  "object-src 'none'","base-uri 'none'","form-action 'self'","frame-ancestors 'none'",
 ].join('; ');
 const headers=new Headers(request.headers);
 headers.set('Content-Security-Policy',csp);
 headers.set('x-nonce',nonce);
 const segment=request.nextUrl.pathname.split('/')[1];
 headers.set('x-ib-lang',segment==='en'?'en':'th');
 headers.set('x-ib-legacy',segment==='en'||segment==='th'?'0':'1');
 const response=NextResponse.next({request:{headers}});
 response.headers.set('Content-Security-Policy',csp);
 response.headers.set('Cache-Control','private, no-store');
 return response;
}
export const config={matcher:['/((?!_next/static|_next/image|favicon.ico|web-healthz|robots.txt|sitemap.xml|og/).*)']};
