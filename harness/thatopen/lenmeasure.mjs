import WebIFC from "web-ifc"; import fs from "fs";
const api=new WebIFC.IfcAPI(); await api.Init();
const mid=api.OpenModel(new Uint8Array(fs.readFileSync("../../model/용담본댐.ifc")),{CIRCLE_SEGMENTS:12});
const SMOOTH=30, smoothDot=Math.cos(SMOOTH*Math.PI/180);
function edgeLens(pos,nor,ia){
  const pm=new Map(),vId=new Int32Array(pos.length/3); let un=0; const uniq=[];
  for(let i=0;i<pos.length;i+=3){const k=Math.round(pos[i]*1e4)+"_"+Math.round(pos[i+1]*1e4)+"_"+Math.round(pos[i+2]*1e4); let id=pm.get(k); if(id===undefined){id=un++;pm.set(k,id);uniq.push(pos[i],pos[i+1],pos[i+2]);} vId[i/3]=id;}
  const nd=(a,b)=>nor[a*3]*nor[b*3]+nor[a*3+1]*nor[b*3+1]+nor[a*3+2]*nor[b*3+2];
  const ed=new Map();
  for(let f=0;f<ia.length/3;f++)for(let j=0;j<3;j++){const oa=ia[f*3+j],ob=ia[f*3+(j+1)%3]; const wa=vId[oa],wb=vId[ob]; let i1,i2,vm,vM; if(wa<wb){i1=wa;i2=wb;vm=oa;vM=ob;}else{i1=wb;i2=wa;vm=ob;vM=oa;} const key=i1+"_"+i2; const e=ed.get(key); if(!e)ed.set(key,{i1,i2,vm,vM,c:1,h:false}); else{e.c++; if(nd(e.vm,vm)<smoothDot||nd(e.vM,vM)<smoothDot)e.h=true;}}
  const lens=[]; for(const e of ed.values()) if(e.c===1||e.h){ const a=e.i1*3,b=e.i2*3; lens.push(Math.hypot(uniq[a]-uniq[b],uniq[a+1]-uniq[b+1],uniq[a+2]-uniq[b+2])); }
  return lens;
}
const cats={grout:[],wall:[],panel:[],rail:[]};
api.StreamAllMeshes(mid,(mesh)=>{ let nm=""; try{const L=api.GetLine(mid,mesh.expressID); nm=((L.ObjectType&&L.ObjectType.value)||(L.Name&&L.Name.value)||"");}catch(e){}
  let cat=null; if(/그라우팅|누수차단벽/.test(nm))cat="grout"; else if(/기본 벽/.test(nm))cat="wall"; else if(/차수벽체/.test(nm))cat="panel"; else if(/난간/.test(nm))cat="rail";
  if(!cat) return; const gs=mesh.geometries;
  for(let i=0;i<gs.size();i++){ const pg=gs.get(i); try{ const g=api.GetGeometry(mid,pg.geometryExpressID); const va=api.GetVertexArray(g.GetVertexData(),g.GetVertexDataSize()); const ia=api.GetIndexArray(g.GetIndexData(),g.GetIndexDataSize());
    const nV=va.length/6; const pos=new Float32Array(nV*3),nor=new Float32Array(nV*3);
    for(let v=0;v<nV;v++){pos[v*3]=va[v*6];pos[v*3+1]=va[v*6+1];pos[v*3+2]=va[v*6+2];nor[v*3]=va[v*6+3];nor[v*3+1]=va[v*6+4];nor[v*3+2]=va[v*6+5];}
    for(const l of edgeLens(pos,nor,ia)) cats[cat].push(l); g.delete(); }catch(e){} }
},0,0);
api.CloseModel(mid);
function stats(a){ if(!a.length)return "none"; a.sort((x,y)=>x-y); const q=p=>a[Math.floor(a.length*p)].toFixed(2);
  const short=a.filter(x=>x<0.6).length; return `n=${a.length} median=${q(0.5)} p25=${q(0.25)} p75=${q(0.75)} <0.6m=${(short/a.length*100).toFixed(0)}%`; }
for(const k of Object.keys(cats)) console.log(k, stats(cats[k]));
