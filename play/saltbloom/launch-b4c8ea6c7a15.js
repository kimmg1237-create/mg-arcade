"use strict";
(() => {
  const pack = {"assets":{"engine":{"file":"engine-afd86044c8a4.bin","size":9471510,"raw":37700666,"hash":"26b61ce95247012ab3dca3ff51e96d1cdbff44ee91a8c20a83e150afca83f1b6"},"arena":{"file":"arena-6fc720aafb4f.bin","size":15964615,"raw":17806776,"hash":"ee5215c5106712b26ac42c59e58cd3fa7e0ac36c9d777285793264a2ca6acc45"},"crystal":{"file":"crystal-49b3ed0ab894.bin","size":5182314,"raw":9437184,"hash":"5ef3ae3ebc9f37fb68c318119b74612559793d5294ba9ea7e7e483fbfb6b118a"}},"offset":14491664,"hash":"0f12e096ec52ee74826358ff7b7e42906d93d0d4f6a489baa85515b4ea7fe23b"};
  const el=id=>document.getElementById(id);
  const cover=el("cover"), canvas=el("canvas");
  // Some ANGLE drivers synchronously drain the GPU queue on every
  // getParameter(SCISSOR_TEST). This canvas belongs solely to the engine.
  // Track the two WebGL calls that can change this flag, keeping all other
  // contexts, queries and state untouched.
  const acquire=canvas.getContext.bind(canvas);
  canvas.getContext=function(type,...args){
    const gl=acquire(type,...args);
    if(!gl || type!=="webgl2")return gl;
    delete canvas.getContext;
    const {SCISSOR_TEST,enable,disable,getParameter}=gl;
    let enabled=gl.isEnabled(SCISSOR_TEST);
    gl.enable=function(cap){
      enable.call(this,cap);
      if(cap===SCISSOR_TEST)enabled=true;
    };
    gl.disable=function(cap){
      disable.call(this,cap);
      if(cap===SCISSOR_TEST)enabled=false;
    };
    gl.getParameter=function(pname){
      return pname===SCISSOR_TEST?enabled:getParameter.call(this,pname);
    };
    canvas.addEventListener("webglcontextrestored",()=>{enabled=gl.isEnabled(SCISSOR_TEST);});
    return gl;
  };
  const language=location.hash==="#en"?"en":location.hash==="#ko"?"ko":"";
  const english=language==="en"||(!language&&!navigator.language.startsWith("ko"));
  const t=(ko,en)=>english?en:ko;
  document.documentElement.lang=english?"en":"ko";
  el("heading").textContent=t("백염호","WHITE BASIN");
  el("gear").textContent=t("PC　 /　 키보드 + 마우스","PC　 /　 KEYBOARD + MOUSE");
  el("tip").textContent=t("거수의 뿔이 빛날 때 두 발을 맞히면 결정벽이 솟아납니다.","Two shots to the glowing horn will raise a wall of crystal.");
  el("retry").textContent=t("다시 시도","Retry");
  el("retry").onclick=()=>location.reload();
  const files=Object.values(pack.assets), total=files.reduce((n,x)=>n+x.size,0);
  const loaded=new Map();
  let failed=false,listener,hideTimer,shown=false;
  function progress(n,phase){
    if(failed||shown)return;
    el("phase").textContent=phase;
    el("bar").value=n;
    el("number").textContent=n+"%";
  }
  function fail(reason){
    if(failed)return;
    failed=true;
    if(document.pointerLockElement)document.exitPointerLock();
    cover.hidden=false;
    cover.style.opacity=1;
    el("heading").textContent="SALTBLOOM";
    el("bar").hidden=true;
    el("number").textContent="";
    el("phase").textContent=t("플레이를 시작할 수 없습니다","Unable to start the game");
    el("tip").textContent=reason;
    el("retry").hidden=false;
  }
  const notify=text=>{
    el("notice").textContent=text;el("notice").hidden=false;
    clearTimeout(hideTimer);hideTimer=setTimeout(()=>el("notice").hidden=true,3400);
  };
  const hash=async data=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)),x=>x.toString(16).padStart(2,"0")).join("");
  async function part(meta){
    const res=await fetch(meta.file,{credentials:"omit",referrerPolicy:"no-referrer"});
    if(!res.ok)throw Error("Game data unavailable");
    let done=0;
    const stream=res.body.pipeThrough(new TransformStream({transform(chunk,out){
      done+=chunk.byteLength; loaded.set(meta.file,done);
      const n=[...loaded.values()].reduce((a,b)=>a+b,0);
      progress(Math.round(88*n/total),n<total?t("전장을 불러오는 중","Loading arena"):t("전장 데이터 확인 중","Verifying data"));
      out.enqueue(chunk);
    }})).pipeThrough(new DecompressionStream("gzip"));
    const bytes=new Uint8Array(await new Response(stream).arrayBuffer());
    if(bytes.length!==meta.raw||await hash(bytes)!==meta.hash)throw Error("Wrong game data");
    return bytes;
  }
  async function fetchPack(file){
    if(file==="basin.wasm")return new Response(await part(pack.assets.engine),{headers:{"Content-Type":"application/wasm"}});
    if(file!=="basin.pck")throw Error("Unexpected game asset");
    const [main,grains]=await Promise.all([part(pack.assets.arena),part(pack.assets.crystal)]);
    const bytes=new Uint8Array(main.length+grains.length),offset=pack.offset;
    bytes.set(main.subarray(0,offset));
    bytes.set(main.subarray(offset),offset+grains.length);
    // Inverse of lossless planar delta encoding. Reconstruct the exact original PCK.
    let i=0;
    for(let c=0;c<4;c++){
      let v=0;
      for(let j=c;j<grains.length;j+=4)bytes[offset+j]=v=(v+grains[i++])&255;
    }
    if(await hash(bytes)!==pack.hash)throw Error("Invalid pack");
    progress(93,t("조명과 반사 효과 준비 중","Preparing light and reflections"));
    return new Response(bytes);
  }
  const send=k=>listener?.(k);
  let tier=1,step=0,resizeHandle=0;
  function resize(){
    resizeHandle=0;
    const w=Math.max(innerWidth,1),h=Math.max(innerHeight,1);
    const area=tier===0?518400:tier===2?2304000:[1296000,921600,746496,518400][step];
    const ratio=Math.min(1,Math.sqrt(area/(w*h)));
    const x=Math.max(1,Math.round(w*ratio)),y=Math.max(1,Math.round(h*ratio));
    if(canvas.width!==x)canvas.width=x;
    if(canvas.height!==y)canvas.height=y;
    window.SB.motion=w/x;
    send("resize");
  }
  const scheduleResize=()=>{if(!resizeHandle)resizeHandle=requestAnimationFrame(resize)};
  window.SB={
    motion:1,
    setBudget(q,level){
      if(tier===q&&step===level)return;
      tier=q;step=level;scheduleResize();
    },
    fetchPack, language, mode:"loading", full:false, stats:[], quality:1, 
    connectGame(cb){listener=cb;progress(97,t("전투 효과 준비 중","Preparing combat effects"));},
    ready(){
      if(failed)return;
      progress(100,t("준비 완료","Ready"));
      shown=true;
      cover.style.opacity=0;
      setTimeout(()=>{if(!failed){cover.hidden=true;canvas.focus({preventScroll:true});}},250);
    },
    setMode(mode,lang){this.mode=mode;document.documentElement.lang=lang?"en":"ko";},
    sample(fps,scale,step,quality,calls,triangles){
      this.quality=quality;
      this.stats.push({mode:this.mode,fps:Math.round(fps*10)/10,scale:Math.round(scale*100/this.motion),step,calls,triangles,width:canvas.width,height:canvas.height});
      if(this.stats.length>120)this.stats.shift();
    },
    toggleFull(){
      const action=document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();
      action?.catch(()=>notify(t("브라우저 전체 화면은 F11을 눌러 전환하세요.","Press F11 for the browser’s full screen.")));
    },
    back(){location.assign("../../games/saltbloom/");}
  };
  resize();
  window.addEventListener("resize",scheduleResize);
  const lost=()=>{if(!document.pointerLockElement)send("lost")};
  document.addEventListener("pointerlockchange",lost);
  document.addEventListener("pointerlockerror",()=>{
    lost();notify(t("계속하기를 눌러 마우스 사용을 허용하세요.","Select Resume and allow mouse capture."));
  });
  document.addEventListener("fullscreenchange",()=>{window.SB.full=!!document.fullscreenElement;send("resize")});
  document.addEventListener("visibilitychange",()=>send(document.hidden?"unfocus":"focus"));
  canvas.addEventListener("webglcontextlost",()=>fail(t("그래픽 연결이 끊겼습니다. 다시 시도해 주세요.","Graphics context lost. Please retry.")));
  canvas.addEventListener("contextmenu",e=>e.preventDefault());
  window.addEventListener("keydown",e=>{
    if(e.key==="Escape"&&window.SB.mode==="combat"&&!document.pointerLockElement){e.preventDefault();e.stopImmediatePropagation();send("lost");}
  },true);
  window.addEventListener("pageshow",e=>{if(e.persisted)send("lost")});
  progress(0,t("전장을 불러오는 중","Loading arena"));
  if(!window.Engine||!window.WebAssembly||!window.DecompressionStream||!window.isSecureContext||
      !Engine.isWebGLAvailable(2)||!canvas.requestPointerLock){
    fail(t("하드웨어 가속과 WebGL 2를 지원하는 PC용 Chrome 또는 Edge에서 열어 주세요.","Open on desktop Chrome or Edge with WebGL 2 and hardware acceleration enabled."));
    return;
  }
  const engine=new Engine({executable:"basin",canvas,canvasResizePolicy:0,focusCanvasOnStart:true,
    ensureCrossOriginIsolationHeaders:false,gdextensionLibs:[],args:[],
    fileSizes:{"basin.wasm":pack.assets.engine.raw,"basin.pck":pack.assets.arena.raw+pack.assets.crystal.raw},
    onExit(){if(!failed)window.SB.back();},
    onPrintError(msg){console.error(msg);}
  });
  const timer=setTimeout(()=>{if(!shown)fail(t("로딩이 지연되고 있습니다. 연결 상태를 확인하고 다시 시도하세요.","Loading timed out. Check the connection and retry."))},180000);
  engine.startGame().then(()=>{if(shown)clearTimeout(timer)}).catch(error=>{
    console.error(error);
    fail(t("전장 데이터를 불러오지 못했습니다. 인터넷 연결과 브라우저의 그래픽 가속 설정을 확인해 주세요.","Check your network and hardware acceleration, then retry."));
  });
})();

