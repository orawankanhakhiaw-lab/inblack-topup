import type {Lang} from '../i18n';
// Real navigation re-renders the root layout and updates html lang/CSP; no sensitive query copied.
export function LanguageLinks({lang,path}:{lang:Lang;path:string}){return <span className="languages" role="group" aria-label={lang==='th'?'ภาษา':'Language'}><a href={'/th'+path} hrefLang="th" lang="th" aria-current={lang==='th'?'page':undefined}>ไทย</a><a href={'/en'+path} hrefLang="en" lang="en" aria-current={lang==='en'?'page':undefined}>EN</a></span>;}
