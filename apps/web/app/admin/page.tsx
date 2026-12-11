import type {Metadata} from 'next';
import AdminConsole from '../components/AdminConsole';
export const metadata:Metadata={title:'Admin | InBlack Top-Up',robots:{index:false,follow:false}};
export default function Page(){return <main className="shell"><header className="top"><a className="brand" href="/"><span className="mark">IB</span> InBlack Top-Up</a><span>Operations / Admin</span></header><AdminConsole/></main>;}
