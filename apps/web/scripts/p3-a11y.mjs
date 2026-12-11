import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from 'playwright';
import axe from 'axe-core';
import lighthouse from 'lighthouse';
import {launch} from 'chrome-launcher';
const base=process.env.P0_TEST_BASE_URL??'http://localhost:8080';
assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname),'localhost only');
const out=path.resolve(process.env.P3_AUDIT_OUTPUT??(process.argv.includes('--axe-only')?'artifacts/a11y/ci':'artifacts/a11y')),baseline=process.argv.includes('--baseline'),browserPath=process.env.P1_CHROMIUM_PATH??chromium.executablePath();
await mkdir(out,{recursive:true});
const result={date:new Date().toISOString(),base,mode:baseline?'baseline':'verification',axe:[],lighthouse:[],keyboard:[],issues:[]};
const pages=['/th','/en','/th/products/diamond-1000','/en/products/diamond-1000','/th/track','/en/my-orders','/admin','/en/products/nonexistent-a11y-page'];
const browser=await chromium.launch({headless:true,executablePath:browserPath,...(process.env.P1_CHROMIUM_PATH?{args:['--no-sandbox']}:{})});
try{
 for(const colorScheme of ['light','dark']){
  const context=await browser.newContext({viewport:{width:320,height:900},colorScheme});
  for(const route of pages){
   const page=await context.newPage();try{
    const response=await page.goto(base+route,{waitUntil:'networkidle'});assert.equal(response.status(),route.endsWith('nonexistent-a11y-page')?404:200);
    await page.evaluate(axe.source);
    const scan=await page.evaluate(async()=>window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}));
    const violations=scan.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}));
    result.axe.push({route,colorScheme,violations,passes:scan.passes.length,incomplete:scan.incomplete.map(v=>v.id)});
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);if(overflow)result.issues.push({route,colorScheme,issue:'horizontal overflow'});
    {
     await page.keyboard.press('Tab');const focus=await page.evaluate(()=>({href:document.activeElement?.getAttribute('href'),visible:document.activeElement?.matches(':focus-visible')}));
     const skip=focus.href==='#main-content';if(!focus.visible)result.issues.push({route,colorScheme,issue:'focus not visible'});if(skip){await page.keyboard.press('Enter');const focused=await page.evaluate(()=>document.activeElement?.id);if(focused!=='main-content')result.issues.push({route,colorScheme,issue:'skip link target did not receive focus'});}
     else result.issues.push({route,colorScheme,issue:'missing first-tab skip link'});
     result.keyboard.push({route,colorScheme,focus,skip});
    }
    console.log('AXE',colorScheme,route,violations.length+' violations',overflow?'OVERFLOW':'320px OK');for(const v of violations)console.log(' ',v.id,v.nodes.map(n=>n.target.join(' ')).join(', '));
   }finally{await page.close();}
  }await context.close();
 }
}finally{await browser.close();}
if(!process.argv.includes('--axe-only'))for(const route of ['/th','/en/products/diamond-1000']){
 const chrome=await launch({chromePath:browserPath,chromeFlags:['--headless','--disable-dev-shm-usage',...(process.env.P1_CHROMIUM_PATH?['--no-sandbox']:[])]});
 try{
  const audit=await lighthouse(base+route,{port:chrome.port,output:['json','html'],logLevel:'error',onlyCategories:['performance','accessibility','best-practices','seo']});
  if(!audit?.lhr||audit.lhr.runtimeError)throw Error('Lighthouse runtime failure: '+audit?.lhr?.runtimeError?.message);
  const lhr=audit.lhr,scores=Object.fromEntries(Object.entries(lhr.categories).map(([k,v])=>[k,Math.round(v.score*100)]));
  const metrics=Object.fromEntries(['first-contentful-paint','largest-contentful-paint','total-blocking-time','cumulative-layout-shift','speed-index'].map(k=>[k,lhr.audits[k]?.numericValue??null]));
  const failed=Object.values(lhr.audits).filter(a=>a.score!==null&&a.score<1&&a.scoreDisplayMode!=='informative').map(a=>({id:a.id,score:a.score,title:a.title}));
  result.lighthouse.push({route,scores,metrics,failed,version:lhr.lighthouseVersion,environment:lhr.environment});
  const slug=route.replaceAll('/','-').slice(1);await writeFile(path.join(out,slug+'.json'),audit.report[0]);await writeFile(path.join(out,slug+'.html'),audit.report[1]);
  console.log('LIGHTHOUSE',route,JSON.stringify(scores),JSON.stringify(metrics));
 }finally{await chrome.kill();}
}
await writeFile(path.join(out,'summary.json'),JSON.stringify(result,null,2)+'\n');
const violations=result.axe.reduce((n,r)=>n+r.violations.length,0);
console.log('AUDIT SUMMARY',violations+' axe rule violations across page/theme samples;',result.issues.length+' keyboard/layout issues; reports:',out);
if(!baseline){assert.equal(violations,0,'WCAG tagged axe violations');assert.deepEqual(result.issues,[]);console.log('ALL ACCESSIBILITY CHECKS PASSED (automated sample; not certification)');}
