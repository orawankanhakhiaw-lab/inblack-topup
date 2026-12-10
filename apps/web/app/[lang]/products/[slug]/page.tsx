import {notFound} from 'next/navigation';
import {isLang} from '../../../i18n';
import {ProductView,detailMetadata} from '../../../views/Product';
type Props={params:Promise<{lang:string;slug:string}>};
export async function generateMetadata({params}:Props){const {lang,slug}=await params;if(!isLang(lang))notFound();return detailMetadata(lang,slug);}
export default async function Page({params}:Props){const {lang,slug}=await params;if(!isLang(lang))notFound();return <ProductView lang={lang} slug={slug}/>;}
