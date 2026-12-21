import { useState } from "react";
import AfriCAD3DViewport from "./AfriCAD3DViewport";
const modes=[{id:"2d-raw",name:"2D Raw"},{id:"2d-finished",name:"2D Finished"},{id:"2d-split",name:"2D Split"},{id:"3d-raw",name:"3D Raw"},{id:"3d-finished",name:"3D Finished"},{id:"3d-split",name:"3D Split"}];
export default function AfriCADWorkspace(){
 const [active,setActive]=useState("3d-finished");
 return <main style={{height:"100%",minHeight:0,overflow:"auto",padding:16,color:"inherit",display:"flex",flexDirection:"column",gap:14}}>
 <header><h1>AfriCAD Engineering Studio</h1><p style={{color:"#9aa7bd",marginTop:6}}>One canonical building model powering synchronized 2D and 3D design.</p></header>
 <nav aria-label="Drawing modes" style={{display:"flex",gap:8,flexWrap:"wrap"}}>{modes.map(m=><button key={m.id} onClick={()=>setActive(m.id)} aria-pressed={active===m.id} style={{padding:"9px 13px",borderRadius:8,border:"1px solid #34445d",background:active===m.id?"#315b9d":"#151f30",color:"#f5f7fb",cursor:"pointer"}}>{m.name}</button>)}</nav>
 {active.startsWith("3d")?<AfriCAD3DViewport/>:<section style={{padding:24,border:"1px solid #34445d",borderRadius:12}}><h2>{modes.find(m=>m.id===active)?.name}</h2><p style={{marginTop:8,color:"#9aa7bd"}}>2D renderer integration is the next stage. The canonical model and geometry engine remain shared.</p></section>}
 </main>
}