import {ProductView,detailMetadata} from '../../views/Product';
export const dynamic='force-dynamic';
type Props={params:Promise<{slug:string}>};
export async function generateMetadata({params}:Props){return detailMetadata('th',(await params).slug);}
export default async function Page({params}:Props){return <ProductView lang="th" legacy slug={(await params).slug}/>;}
