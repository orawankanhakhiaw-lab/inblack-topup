'use client';
import {createContext,useContext,type ReactNode} from 'react';
import type {Lang} from '../i18n';
const Context=createContext<{lang:Lang;legacy:boolean}>({lang:'th',legacy:true});
export function Language({lang,legacy,children}:{lang:Lang;legacy:boolean;children:ReactNode}){return <Context.Provider value={{lang,legacy}}>{children}</Context.Provider>;}
export const useLanguage=()=>useContext(Context);
