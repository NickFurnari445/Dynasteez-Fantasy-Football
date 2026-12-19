import { Suspense } from "react";
import { PlayoffBoard } from "../components/playoff-board";
export const metadata = { title: "Playoffs" };
export default function Playoffs({searchParams}:{searchParams:Promise<{season?:string}>}) {
  return <Suspense fallback={<p>Loading the bracket…</p>}><PlayoffBoard query={searchParams}/></Suspense>;
}
