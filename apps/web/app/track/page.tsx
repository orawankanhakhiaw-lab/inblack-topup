import {PrivateView,privateMetadata} from '../views/Private';
export const metadata=privateMetadata('th','track');
export default function Page(){return <PrivateView lang="th" kind="track" legacy/>;}
