import type {MetadataRoute} from 'next';
import {loadProducts} from './catalog';
import {canonical,alternatives} from './seo';
export const dynamic='force-dynamic';
export default async function sitemap():Promise<MetadataRoute.Sitemap>{
 const products=await loadProducts();
 const paths=['',...(products??[]).map(p=>'/products/'+p.slug)];
 return paths.flatMap(path=>(['th','en'] as const).map(lang=>({url:canonical(lang,path),alternates:{languages:alternatives(lang,path).languages}})));
}
