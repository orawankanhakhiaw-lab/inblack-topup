import type {MetadataRoute} from 'next';
import {absolute} from './seo';
export const dynamic='force-dynamic';
export default function robots():MetadataRoute.Robots{
 return {rules:{userAgent:'*',allow:'/',disallow:['/api/','/admin','/track','/my-orders','/th/track','/en/track','/th/my-orders','/en/my-orders','/th/admin','/en/admin','/mock-pay/','/metrics']},sitemap:absolute('/sitemap.xml')};
}
