import type {Metadata} from 'next';
import Link from 'next/link';
import MyOrders from '../components/MyOrders';
export const dynamic='force-dynamic';
export const metadata:Metadata={title:'My Orders | InBlack Top-Up',robots:{index:false,follow:false}};
export default function Page(){return <main className="shell"><header className="top"><Link href="/" className="brand">InBlack Top-Up</Link><nav><Link href="/track">ติดตามออเดอร์</Link></nav></header><MyOrders/></main>;}
