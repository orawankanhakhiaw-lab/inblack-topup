import {notFound} from 'next/navigation';
import {HomeView} from '../views/Home';
import {isLang} from '../i18n';
import {homeMetadata} from '../seo';
type Props={params:Promise<{lang:string}>};
export async function generateMetadata({params}:Props){const {lang}=await params;if(!isLang(lang))notFound();return homeMetadata(lang);}
export default async function Page({params}:Props){const {lang}=await params;if(!isLang(lang))notFound();return <HomeView lang={lang}/>;}
