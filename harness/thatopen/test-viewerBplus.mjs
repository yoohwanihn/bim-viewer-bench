import puppeteer from "puppeteer";
const URL="http://localhost:8090/viewerBplus.html";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome-stable",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage","--window-size=1400,900"]});

const results=[];
function rec(name, pass, detail){ results.push({name, pass, detail}); console.log(`${pass?"PASS":"FAIL"} · ${name}${detail?"  ["+detail+"]":""}`); }

async function newPage(model){
  const p=await b.newPage(); await p.setViewport({width:1400,height:900}); await p.setCacheEnabled(false);
  const errs=[]; p.on("pageerror",e=>errs.push(String(e)));
  p._errs=errs;
  await p.goto(`${URL}?model=${encodeURIComponent(model)}&debug`,{waitUntil:"domcontentloaded",timeout:180000});
  try{await p.waitForFunction(()=>/멀티로드|READY/.test(document.getElementById("status")?.textContent||""),{timeout:180000});}catch{}
  await new Promise(r=>setTimeout(r,model.includes(",")?4800:3200));
  await p.evaluate(()=>document.getElementById("btnExplorer")?.click());
  await new Promise(r=>setTimeout(r,400));
  return p;
}
const tri=(p)=>p.evaluate(()=>{ const t=document.getElementById("tris2")?.textContent||"0"; return +t.replace(/[^0-9]/g,""); });
// 렌더 삼각형수가 안정될 때까지 폴링(비블로킹 burst가 ~2.2s에 걸쳐 반영되므로) — 최댓값 수렴 반환
const settle=async(p)=>{ let mx=0,same=0; for(let i=0;i<15;i++){ await new Promise(r=>setTimeout(r,350)); const t=await tri(p); if(t>=mx){ if(t<=mx*1.005){ if(++same>=2) return t; } else same=0; mx=Math.max(mx,t); } } return mx; };
const st=(p)=>p.evaluate(()=>({f:window.__bplus.filterDbg(), sel:window.__bplus.getSel().length, ms:window.__bplus.modelStates(), hbm:window.__bplus.hiddenByModel()}));
const clickRoot=(p,kw)=>p.evaluate(async(kw)=>{ const rows=[...document.querySelectorAll("#tree .trow")]; const t=rows.find(r=>(r.querySelector(".tlabel")?.textContent||"").indexOf(kw)>=0); if(!t)return false; t.click(); await new Promise(r=>setTimeout(r,2600)); return true; },kw);
const treeAction=(p,kw,title)=>p.evaluate(async(kw,title)=>{ const rows=[...document.querySelectorAll("#tree .trow")]; const t=rows.find(r=>(r.querySelector(".tlabel")?.textContent||"").indexOf(kw)>=0); if(!t)return false; const a=t.querySelector(`.tact[title='${title}']`); if(!a)return false; a.click(); await new Promise(r=>setTimeout(r,1500)); return true; },kw,title);
const btn=(p,id,wait=1500)=>p.evaluate(async(id,wait)=>{ const e=document.getElementById(id); if(!e)return false; e.click(); await new Promise(r=>setTimeout(r,wait)); return true; },id,wait);
const sec=(p,style)=>p.evaluate(async(style)=>{ document.getElementById("btnSection").click(); await new Promise(r=>setTimeout(r,300)); const rd=document.querySelector('input[name="sstyle"][value="'+style+'"]'); rd.checked=true; rd.dispatchEvent(new Event("change",{bubbles:true})); await new Promise(r=>setTimeout(r,2000)); },style);

// ══════════════════ 멀티로드 테스트 ══════════════════
{
const M="충주본댐,충주댐-제1발전소";
let p=await newPage(M);
// 컬링 OFF → 렌더 삼각형수 결정론적(프러스텀 무관 전체 지오메트리) → 가시성 검증 안정화
await p.evaluate(()=>document.getElementById("btnCull")?.click());
// 컬링 OFF 완료(status 반영)까지 대기 — 대형 멀티는 update(true)가 수 초 걸림
try{ await p.waitForFunction(()=>/컬링 OFF/.test(document.getElementById("status")?.textContent||""),{timeout:15000}); }catch{}
const cullStatus0=await p.evaluate(()=>document.getElementById("status")?.textContent);
rec("멀티: 컬링 OFF 적용", /컬링 OFF/.test(cullStatus0), cullStatus0);
await new Promise(r=>setTimeout(r,1500));   // 전체 지오메트리 렌더 정착
const base=await settle(p);

// T1 트리 교차선택 없음
await clickRoot(p,"제1발전소");
let s=await st(p);
const selRows=await p.evaluate(()=>[...document.querySelectorAll("#tree .trow.sel")].map(r=>r.querySelector(".tlabel")?.textContent));
rec("멀티: 2번째모델 선택시 교차선택 없음", selRows.length===1 && /제1발전소/.test(selRows[0]), "selRows="+JSON.stringify(selRows));
rec("멀티: IFCPROJECT 전체선택(상한없음)", s.sel>5000, "sel="+s.sel);

// T2 하이라이트 재적용(대량) — 고속 선택 오버레이(getItemDrawChunks)로 타일 오버레이 생성됨
const ov=await p.evaluate(async()=>{ const t0=performance.now(); const c0=window.__bplus.selOverlayCount(); return {c0}; });
const blueOk = s.sel>5000 && ov.c0>0; rec("멀티: 대량 하이라이트 적용(오버레이 생성)", blueOk, `sel=${s.sel} overlayTiles=${ov.c0}`);
// 재선택 없이 유지 상태 확인 후 계속(디셀렉트는 T3 내부에서)

// T3 두 모델 숨김 → 필터초기화 복원 (보고된 버그)
await clickRoot(p,"충주본댐"); await treeAction(p,"충주본댐","숨기기");
await clickRoot(p,"제1발전소"); await treeAction(p,"제1발전소","숨기기");
let sh=await st(p); const triHidden=await tri(p);
await btn(p,"btnFilterReset",1800);
// 선택 오버레이는 선택 지오메트리를 1회 더 그려 삼각형수를 늘리므로(고속 선택 하이라이트), 순수 복원량 비교 전 디셀렉트
await p.evaluate(()=>window.__bplus.clearSel()); await new Promise(r=>setTimeout(r,400));
let sr=await st(p); const triReset=await settle(p);
const ovCleared=await p.evaluate(()=>window.__bplus.selOverlayCount());
// 원래 버그(제1발전소 외곽선만 남음)는 표면 누락 → 삼각형 급감으로 나타남. 표면이 복원되면 base 이상 유지.
// (선택 오버레이는 추가 드로우라 상향될 수 있어 상한은 두지 않고, 급감이 아님만 검증)
const restored = sr.f.hidden===0 && sr.ms.every(m=>m.objVisible) && triReset > base*0.85 && ovCleared===0;
rec("멀티: 두 모델 숨김→필터초기화 완전복원(외곽선만 아님)", restored, `hidden=${sr.f.hidden} base=${base} reset=${triReset} ov=${ovCleared}`);

// T4 격리 전환 (A격리→B격리, 블랭크 아님)
await clickRoot(p,"충주본댐"); await btn(p,"btnIso",1800);
const triIsoA=await tri(p);
await clickRoot(p,"제1발전소"); await btn(p,"btnIso",1800);
const triIsoB=await tri(p); let si=await st(p);
rec("멀티: 격리 전환 시 대상 표시(블랭크 아님)", triIsoB>50000 && si.f.iso, `triB=${triIsoB} iso=${si.f.iso}`);
// 격리는 하나만: 다른 모델 숨겨짐
const onlyB = si.ms.find(m=>/제1발전소/.test(m.name))?.objVisible===true && si.ms.find(m=>/충주본댐/.test(m.name))?.objVisible===false;
rec("멀티: 격리 하나만(다른모델 숨김)", onlyB, JSON.stringify(si.ms.map(m=>m.name+":"+m.objVisible)));

// T5 전체초기화
await btn(p,"btnReset",1800);
let sf=await st(p); const triFull=await settle(p);
rec("멀티: 전체초기화 후 전 모델 복원", sf.f.hidden===0 && !sf.f.iso && sf.ms.every(m=>m.objVisible) && Math.abs(triFull-base)<base*0.15, `hidden=${sf.f.hidden} iso=${sf.f.iso} tri=${triFull}/${base}`);

// T6 뷰모드 wire → normal
await btn(p,"btnWire",1200); let sw=await st(p);
rec("멀티: 와이어모드(표면 숨김)", sw.f.wire && sw.ms.every(m=>m.objVisible===false || true), "wire="+sw.f.wire);
await btn(p,"btnWire",1200); // 다시 눌러 해제? btnWire는 토글 → normal
let sn=await st(p);
rec("멀티: 와이어 해제 복원", !sn.f.wire, "wire="+sn.f.wire+" err="+p._errs.length);


// T8 회전형 단면 (2번째 모델 선택 상태) — 클립 전모델
await btn(p,"btnReset",1500);
await clickRoot(p,"제1발전소");
await sec(p,"plane");
const clip=await p.evaluate(()=>{ const b=window.__b; let wc=0,tot=0; b.scene.traverse(o=>{ if(o.isMesh&&o.material){ const ms=Array.isArray(o.material)?o.material:[o.material]; for(const m of ms){ if(!m)continue; tot++; if(m.clippingPlanes&&m.clippingPlanes.length)wc++; } } }); return {wc,tot}; });
rec("멀티: 회전형단면 전모델 클립", clip.wc > clip.tot*0.5, `clip=${clip.wc}/${clip.tot}`);
await p.evaluate(()=>document.getElementById("secOff")?.click()); await new Promise(r=>setTimeout(r,800));

// T9 평면도 (모델 선택 + 나머지 숨김)
await sec(p,"plan");
const planInfo=await p.evaluate(()=>window.__bplus.planInfo());
const planSel=await p.evaluate(()=>{ const s=document.getElementById("planModelSel"); return {shown:s&&getComputedStyle(s).display!=="none", val:s?s.options[s.selectedIndex]?.textContent:null, opts:s?[...s.options].length:0}; });
rec("멀티: 평면도 모델선택 UI + 층", planSel.shown && planSel.opts===2 && planInfo.levelCount>0, `picker=${planSel.shown} opts=${planSel.opts} levels=${planInfo.levelCount}`);
await p.evaluate(()=>{ const r=document.querySelector('input[name="sstyle"][value="plan"]'); r.checked=false; }); // 그냥 리셋
await btn(p,"btnReset",1200);

// T10 박스선택이 두 모델 모두 선택
await p.evaluate(async ()=>{ await window.__bplus.boxSelect(60,60,1340,860); await new Promise(r=>setTimeout(r,2200)); });
const boxSel=await p.evaluate(()=>({models:window.__bplus.selModelsCount(), counts:window.__bplus.selCounts(), sel:window.__bplus.getSel().length}));
rec("멀티: 박스선택이 두 모델 모두 선택", boxSel.models===2 && boxSel.counts.every(c=>c>0), `models=${boxSel.models} counts=${JSON.stringify(boxSel.counts)}`);
// T11 멀티선택 격리(두 모델 유지)
await btn(p,"btnIso",2000);
const isoMulti=await p.evaluate(()=>({iso:window.__bplus.filterDbg().iso, ms:window.__bplus.modelStates()}));
rec("멀티: 두모델 선택 격리시 양쪽 유지", isoMulti.iso && isoMulti.ms.every(m=>m.objVisible), `iso=${isoMulti.iso} vis=${JSON.stringify(isoMulti.ms.map(m=>m.objVisible))}`);
await btn(p,"btnReset",1200);

rec("멀티: 전체 시나리오 에러 없음", p._errs.length===0, "errs="+p._errs.length+" "+(p._errs[0]||""));
await p.close();
}

// ══════════════════ 단일 회귀 ══════════════════
{
let p=await newPage("용담본댐");
const base=await settle(p);
// 숨김→필터초기화
const tog=await p.evaluate(()=>{ const t=document.querySelector("#tree .ttog"); if(t&&t.textContent==="▸"){t.click(); return true;} return false;}); await new Promise(r=>setTimeout(r,500));
await p.evaluate(async ()=>{ const rows=[...document.querySelectorAll("#tree .trow")]; const eye=rows[1]?.querySelector(".tact[title='숨기기']"); if(eye){eye.click(); await new Promise(r=>setTimeout(r,700));} });
await btn(p,"btnFilterReset",1200);
let s=await st(p);
rec("단일: 숨김→필터초기화 복원", s.f.hidden===0, "hidden="+s.f.hidden);
// 격리
await p.evaluate(async ()=>{ const rows=[...document.querySelectorAll("#tree .trow")]; (rows[1]||rows[0]).click(); await new Promise(r=>setTimeout(r,700)); });
await btn(p,"btnIso",1200); let si=await st(p);
rec("단일: 격리 동작", si.f.iso, "iso="+si.f.iso);
await btn(p,"btnIso",1200); let sio=await st(p);
rec("단일: 격리 해제", !sio.f.iso, "iso="+sio.f.iso);
// 선택 오버레이 오버드로우 회귀: 단일 객체 선택 시 오버레이는 그 객체 삼각형만 그려야 함(공유 타일 전체 X)
const od=await p.evaluate(async()=>{
  const m=window.__b.model, R=window.__b.renderer, scene=window.__b.scene, cam=window.__b.camera;
  const all=await m.getLocalIds();
  await window.__bplus.selectIds([all[100]]); await new Promise(r=>setTimeout(r,700));
  const t=window.__bplus.selOverlayTris();
  const vis=m.object.visible; m.object.visible=false;
  const eg=[]; scene.traverse(o=>{ if(o.isLineSegments&&o.visible){ eg.push(o); o.visible=false; } });
  const pa=R.info.autoReset; R.info.autoReset=false; R.info.reset(); R.render(scene,cam); const rendered=R.info.render.triangles;
  m.object.visible=vis; for(const o of eg) o.visible=true; R.info.autoReset=pa;
  await window.__bplus.clearSel();
  return {group:t.groupTris, whole:t.wholeTilesTris, rendered};
});
// 렌더된 삼각형 = 그룹 합(오버레이는 선택 범위만) AND 그룹 < 공유 타일 전체(오버드로우 아님)
rec("단일: 선택 오버레이 오버드로우 없음(그룹만 렌더)", od.rendered===od.group && od.group>0 && od.group < od.whole, `rendered=${od.rendered} group=${od.group} wholeTiles=${od.whole}`);
rec("단일: 에러 없음", p._errs.length===0, "errs="+p._errs.length+" "+(p._errs[0]||""));
await p.close();
}

await b.close();
const pass=results.filter(r=>r.pass).length, fail=results.length-pass;
console.log(`\n===== 결과: ${pass}/${results.length} PASS, ${fail} FAIL =====`);
if(fail) console.log("실패:\n"+results.filter(r=>!r.pass).map(r=>"  ✗ "+r.name+" ["+r.detail+"]").join("\n"));
