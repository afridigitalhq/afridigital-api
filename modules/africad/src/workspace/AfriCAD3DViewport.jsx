import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createAfriCADBuildingModel } from "../../core/model/AfriCADBuildingModel.js";
import { createAfriCAD3DGeometryEngine } from "../../core/geometry/AfriCAD3DGeometryEngine.js";

const sample = createAfriCADBuildingModel({
 project:{id:"africad-preview",name:"AfriCAD Engineering Preview",jurisdiction:"NG"},
 site:{width:20000,depth:20000},
 building:{width:10000,depth:8000,origin:{x:1000,y:2000},orientation:0},
 storeys:[{id:"ground",name:"Ground Floor",elevation:0,height:3000,rooms:[],walls:[
 {id:"wall-front",start:{x:0,y:0},end:{x:10000,y:0},thickness:200,height:3000},
 {id:"wall-right",start:{x:10000,y:0},end:{x:10000,y:8000},thickness:200,height:3000},
 {id:"wall-back",start:{x:10000,y:8000},end:{x:0,y:8000},thickness:200,height:3000},
 {id:"wall-left",start:{x:0,y:8000},end:{x:0,y:0},thickness:200,height:3000}
 ],openings:[{id:"door",type:"door",wallId:"wall-front",offset:1200,width:1000,height:2100,sillHeight:0},{id:"window",type:"window",wallId:"wall-front",offset:4000,width:1600,height:1200,sillHeight:900}]}],
 roof:{type:"gable",pitch:25}
});
const engine=createAfriCAD3DGeometryEngine();
const vector=p=>new THREE.Vector3(p.x/1000,p.z/1000,p.y/1000);
function polygon(points,material){
 const geometry=new THREE.BufferGeometry();
 const vertices=[];
 points.forEach(p=>{const v=vector(p);vertices.push(v.x,v.y,v.z)});
 const indices=[];
 for(let i=1;i<points.length-1;i++)indices.push(0,i,i+1);
 geometry.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
 geometry.setIndex(indices);geometry.computeVertexNormals();
 return new THREE.Mesh(geometry,material);
}
function solidMesh(s,material){
 const geometry=new THREE.BufferGeometry();
 const vertices=s.mesh.vertices.flatMap(p=>{const v=vector(p);return [v.x,v.y,v.z]});
 const indices=[];
 s.mesh.faces.forEach(face=>{for(let i=1;i<face.length-1;i++)indices.push(face[0],face[i],face[i+1])});
 geometry.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
 geometry.setIndex(indices);geometry.computeVertexNormals();
 const mesh=new THREE.Mesh(geometry,material);mesh.userData={kind:"Wall",id:s.wallId};return mesh;
}
export default function AfriCAD3DViewport({model=null}){
 const host=useRef(null),sceneRef=useRef(null),[mode,setMode]=useState("finished"),[selected,setSelected]=useState("Nothing selected"),[visible,setVisible]=useState("all"),[error,setError]=useState("");
 const activeModel=model||sample;
 useEffect(()=>{
  const root=host.current;if(!root)return;
  let result;
  try{result=engine.generate(activeModel)}catch(e){setError(e.message);return}
  setError("");
  const scene=new THREE.Scene();scene.background=new THREE.Color("#101827");
  const camera=new THREE.PerspectiveCamera(45,1,.1,1000);camera.position.set(15,13,18);
  const renderer=new THREE.WebGLRenderer({antialias:true,alpha:false});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.outputColorSpace=THREE.SRGBColorSpace;root.appendChild(renderer.domElement);
  scene.add(new THREE.HemisphereLight(0xffffff,0x526078,2));
  const sun=new THREE.DirectionalLight(0xffffff,3);sun.position.set(10,20,12);sun.castShadow=true;scene.add(sun);
  const grid=new THREE.GridHelper(30,30,0x53657c,0x28374b);grid.position.set(6,0,6);scene.add(grid);
  const building=new THREE.Group();scene.add(building);
  const raw=new THREE.MeshStandardMaterial({color:0x9eabbc,roughness:.9,wireframe:false,side:THREE.DoubleSide});
  const finished=new THREE.MeshStandardMaterial({color:0xd4c7ad,roughness:.82,side:THREE.DoubleSide});
  const floorMat=new THREE.MeshStandardMaterial({color:0x64748b,side:THREE.DoubleSide});
  const roofMat=new THREE.MeshStandardMaterial({color:0x596d87,roughness:.8,side:THREE.DoubleSide});
  result.storeys.forEach((storey,index)=>{
   const group=new THREE.Group();group.name=storey.id;group.userData.storeyId=storey.id;building.add(group);
   group.add(polygon(storey.floor,floorMat));
   storey.walls.forEach(w=>w.solids.forEach(s=>group.add(solidMesh(s,mode==="raw"?raw:finished))));
  });
  result.roof.faces.forEach(face=>{const mesh=polygon(face,roofMat);mesh.userData={kind:"Roof",id:"roof"};building.add(mesh)});
  const box=new THREE.Box3().setFromObject(building);
  const center=box.getCenter(new THREE.Vector3());const size=box.getSize(new THREE.Vector3());
  const span=Math.max(size.x,size.y,size.z,8);
  camera.position.set(center.x+span*1.5,center.y+span*1.15,center.z+span*1.6);
  const controls=new OrbitControls(camera,renderer.domElement);controls.target.copy(center);controls.enableDamping=true;controls.dampingFactor=.07;controls.update();
  const resize=()=>{const w=root.clientWidth,h=root.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix()};
  const observer=new ResizeObserver(resize);observer.observe(root);resize();
  const raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2();
  const pick=e=>{const rect=renderer.domElement.getBoundingClientRect();pointer.x=((e.clientX-rect.left)/rect.width)*2-1;pointer.y=-((e.clientY-rect.top)/rect.height)*2+1;raycaster.setFromCamera(pointer,camera);const hit=raycaster.intersectObjects(building.children,true)[0];setSelected(hit?(hit.object.userData.id||hit.object.parent?.name||"Building"):"Nothing selected")};
  renderer.domElement.addEventListener("click",pick);
  let frame;const animate=()=>{frame=requestAnimationFrame(animate);controls.update();renderer.render(scene,camera)};animate();
  sceneRef.current={building,renderer,controls,scene};
  return()=>{cancelAnimationFrame(frame);observer.disconnect();renderer.domElement.removeEventListener("click",pick);controls.dispose();renderer.dispose();root.removeChild(renderer.domElement);sceneRef.current=null};
 },[activeModel]);
 useEffect(()=>{const s=sceneRef.current;if(!s)return;s.building.traverse(o=>{if(o.isMesh&&o.userData.storeyId)o.visible=visible==="all"||o.userData.storeyId===visible});},[visible]);
 useEffect(()=>{const s=sceneRef.current;if(!s)return;s.building.traverse(o=>{if(o.isMesh&&o.userData.kind==="Wall")o.material=mode==="raw"?new THREE.MeshStandardMaterial({color:0x9eabbc,side:THREE.DoubleSide}):new THREE.MeshStandardMaterial({color:0xd4c7ad,roughness:.82,side:THREE.DoubleSide})})},[mode]);
 return <section style={{display:"flex",flexDirection:"column",height:"100%",minHeight:420,background:"#0b1220",border:"1px solid #29364a",borderRadius:14,overflow:"hidden"}}>
 <header style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap",padding:12,borderBottom:"1px solid #29364a"}}>
 <strong style={{marginRight:"auto"}}>3D Engineering Viewport</strong>
 <button onClick={()=>setMode("raw")}>Raw</button><button onClick={()=>setMode("finished")}>Finished</button>
 <button onClick={()=>setVisible("all")}>All storeys</button>
 {resultStoreys(activeModel).map(s=><button key={s.id} onClick={()=>setVisible(s.id)}>{s.name}</button>)}
 </header>
 <div ref={host} style={{flex:1,minHeight:360,position:"relative"}}/>
 <footer style={{padding:"9px 12px",fontSize:12,color:"#aab8cc",display:"flex",justifyContent:"space-between",gap:8,flexWrap:"wrap"}}>
 <span>{model?"Connected model":"Sample engineering preview"} · {mode.toUpperCase()} · Orbit / zoom / pan enabled</span><span>Selection: {selected}</span>
 </footer>{error&&<p role="alert" style={{padding:12,color:"#ff9b9b"}}>{error}</p>}
 </section>
}
function resultStoreys(model){try{return engine.generate(model).storeys.map(s=>({id:s.id,name:s.name}))}catch{return []}}
