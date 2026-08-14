import puppeteer from "puppeteer";
const b=await puppeteer.launch({headless:"new",executablePath:"/usr/bin/google-chrome",args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage();
await p.goto("http://localhost:8090/viewerBplus.html?model=용담본댐",{waitUntil:"load",timeout:90000});
await p.waitForFunction(()=>/READY/.test(document.getElementById("status").textContent),{timeout:150000}).catch(()=>{});
await new Promise(r=>setTimeout(r,3000));
const info=await p.evaluate(()=>{ const V=window.__b; let res=null;
  V.model.object.traverse(o=>{ if(res) return; if(o.isMesh){ const m=Array.isArray(o.material)?o.material[0]:o.material;
    if(m&&m.type==='ShaderMaterial'){
      res={ uniforms:Object.keys(m.uniforms||{}),
        attribs:Object.keys(o.geometry.attributes),
        // fragment shader에서 색 관련 라인
        fragColorLines:(m.fragmentShader||"").split("\n").filter(l=>/color|Color|diffuse|gl_FragColor|outgoing/.test(l)).slice(0,12),
        vertColorLines:(m.vertexShader||"").split("\n").filter(l=>/color|Color|instance|vColor/.test(l)).slice(0,12)
      };
    }
  }});
  return res;
});
console.log(JSON.stringify(info,null,1));
await b.close();
