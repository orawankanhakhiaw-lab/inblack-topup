import {notFound} from 'next/navigation';
import {isLang} from '../../i18n';
import {PrivateView,privateMetadata} from '../../views/Private';
type Props={params:Promise<{lang:string}>};
export async function generateMetadata({params}:Props){const {lang}=await params;if(!isLang(lang))notFound();return privateMetadata(lang,'my-orders');}
export default async function Page({params}:Props){const {lang}=await params;if(!isLang(lang))notFound();return <PrivateView lang={lang} kind="my-orders"/>;}
