import {HomeView} from './views/Home';
import {homeMetadata} from './seo';
export const dynamic='force-dynamic';
export function generateMetadata(){return homeMetadata('th');}
export default function Home(){return <HomeView lang="th" legacy/>;}
