import WebIFC from "web-ifc"; import fs from "fs";
const api=new WebIFC.IfcAPI(); await api.Init();
const mid=api.OpenModel(new Uint8Array(fs.readFileSync("../../model/용담본댐.ifc")),{CIRCLE_SEGMENTS:12});
const cnt=new Map();
api.StreamAllMeshes(mid,(mesh)=>{
  try{ const line=api.GetLine(mid, mesh.expressID);
    const ot=(line.ObjectType&&line.ObjectType.value)||(line.Name&&line.Name.value)||"?";
    // 접두 코드/핵심어만
    const key=ot.replace(/^일반 모델 : /,"").split(":")[0].trim().slice(0,40);
    cnt.set(key,(cnt.get(key)||0)+1);
  }catch(e){}
},0,0);
api.CloseModel(mid);
const arr=[...cnt.entries()].sort((a,b)=>b[1]-a[1]);
for(const [k,v] of arr.slice(0,40)) console.log(v, k);
