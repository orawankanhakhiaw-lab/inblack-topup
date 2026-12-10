import type {Metadata} from 'next';
import Link from 'next/link';
import {Tracking} from '../components/Tracking';
export const metadata:Metadata={title:'ติดตามออเดอร์ | InBlack',robots:{index:false,follow:false}};
export default function TrackPage(){return <main className="shell"><header className="top"><Link className="brand" href="/"><span className="mark">IB</span> InBlack Top-Up</Link><Link href="/">กลับร้านค้า</Link></header><Tracking/></main>;}
