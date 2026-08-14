import WebIFC from "web-ifc"; import * as THREE from "three"; import fs from "fs";
const api=new WebIFC.IfcAPI(); await api.Init();
const mid=api.OpenModel(new Uint8Array(fs.readFileSync("../../model/용담본댐.ifc")),{CIRCLE_SEGMENTS:12});
const SMOOTH=30, smoothDot=Math.cos(SMOOTH*Math.PI/180);
function edgeCount(pos,nor,ia){
  const pm=new Map(),vId=new Int32Array(pos.length/3); let un=0;
  for(let i=0;i<pos.length;i+=3){const k=Math.round(pos[i]*1e4)+"_"+Math.round(pos[i+1]*1e4)+"_"+Math.round(pos[i+2]*1e4); let id=pm.get(k); if(id===undefined){id=un++;pm.set(k,id);} vId[i/3]=id;}
  const nd=(a,b)=>nor[a*3]*nor[b*3]+nor[a*3+1]*nor[b*3+1]+nor[a*3+2]*nor[b*3+2];
  const ed=new Map();
  for(let f=0;f<ia.length/3;f++)for(let j=0;j<3;j++){const oa=ia[f*3+j],ob=ia[f*3+(j+1)%3]; const wa=vId[oa],wb=vId[ob]; let i1,i2,vm,vM; if(wa<wb){i1=wa;i2=wb;vm=oa;vM=ob;}else{i1=wb;i2=wa;vm=ob;vM=oa;} const key=i1+"_"+i2; const e=ed.get(key); if(!e)ed.set(key,{vm,vM,c:1,h:false}); else{e.c++; if(nd(e.vm,vm)<smoothDot||nd(e.vM,vM)<smoothDot)e.h=true;}}
  let n=0; for(const e of ed.values()) if(e.c===1||e.h) n++;
  return n;
}
const per=[];
api.StreamAllMeshes(mid,(mesh)=>{ let tot=0; const gs=mesh.geometries;
  for(let i=0;i<gs.size();i++){ const pg=gs.get(i);
    try{ const g=api.GetGeometry(mid,pg.geometryExpressID); const va=api.GetVertexArray(g.GetVertexData(),g.GetVertexDataSize()); const ia=api.GetIndexArray(g.GetIndexData(),g.GetIndexDataSize());
      const nV=va.length/6; const pos=new Float32Array(nV*3),nor=new Float32Array(nV*3);
      for(let v=0;v<nV;v++){pos[v*3]=va[v*6];pos[v*3+1]=va[v*6+1];pos[v*3+2]=va[v*6+2];nor[v*3]=va[v*6+3];nor[v*3+1]=va[v*6+4];nor[v*3+2]=va[v*6+5];}
      tot+=edgeCount(pos,nor,ia); g.delete();
    }catch(e){}
  }
  let name=""; try{ const L=api.GetLine(mid,mesh.expressID); name=((L.ObjectType&&L.ObjectType.value)||(L.Name&&L.Name.value)||"").replace(/^일반 모델 : /,"").split(":")[0].slice(0,32);}catch(e){}
  per.push([tot,name]);
},0,0);
api.CloseModel(mid);
per.sort((a,b)=>b[0]-a[0]);
console.log("=== 엣지 최다 요소 top15 ==="); for(const [n,nm] of per.slice(0,15)) console.log(n, nm);
const buckets={"<50":0,"50-200":0,"200-1000":0,"1000-5000":0,">5000":0};
for(const [n] of per){ if(n<50)buckets["<50"]++; else if(n<200)buckets["50-200"]++; else if(n<1000)buckets["200-1000"]++; else if(n<5000)buckets["1000-5000"]++; else buckets[">5000"]++; }
console.log("분포:", JSON.stringify(buckets));
