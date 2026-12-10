import {PrivateView,privateMetadata} from '../views/Private';
export const metadata=privateMetadata('th','my-orders');
export default function Page(){return <PrivateView lang="th" kind="my-orders" legacy/>;}
