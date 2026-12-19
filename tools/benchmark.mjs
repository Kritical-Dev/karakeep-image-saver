// Run identical offline scenarios against two built userscripts. Count DOM
// queries as well as wall time so results are useful on slower CI machines.
import assert from "node:assert/strict";
const setup = (script, host, html, count = 150) => `
  document.body.innerHTML=Array.from({length:${count}},(_,i)=>
    ${JSON.stringify(html)}.replaceAll("photo.jpg",i+".jpg")).join("");
  window.queries=0;
  for(const proto of [Document.prototype,Element.prototype]){
    const query=proto.querySelectorAll;
    proto.querySelectorAll=function(...args){ window.queries++; return query.apply(this,args); };
  }
  window.transfers=0;
  document.addEventListener("click",()=>window.clickedAt=performance.now(),true);
  window.db={};
  window.start=performance.now();
  ((location,GM_registerMenuCommand,GM_getValue,GM_setValue,GM_xmlhttpRequest,GM_download)=>{
    ${script}
  })(new URL("https://${host}/"),()=>{},(k,d)=>window.db[k]??d,(k,v)=>window.db[k]=v,
     o=>setTimeout(()=>o.onload({status:200,responseHeaders:"Content-Type: image/jpeg"}),20),
     o=>setTimeout(()=>{o.onload();window.transfers++;window.doneAt=performance.now()},35));
  return Math.round(performance.now()-window.start);
`;
const feed = `
  const delay = ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const marker="[data-social-download]";
  await delay(350);
  const cards=[...document.body.children];
  window.queries=0;
  for (let i=0;i<20;i++){window.dispatchEvent(new Event("scroll"));await delay(20)}
  await delay(240);
  const scrolling=window.queries;
  const latencies=[],queries=[];
  for (let i=0;i<9;i++){
    const card=cards[i+25];
    window.queries=0;
    const start=performance.now();
    card.querySelector(marker).remove();
    while(!card.querySelector(marker)){
      if(performance.now()-start>2500)throw new Error("Control was not restored");
      await delay(4);
    }
    latencies.push(Math.round(performance.now()-start));
    queries.push(window.queries);
  }
  const median=a=>a.sort((a,b)=>a-b)[4];
  return {scrollQueries:scrolling,updateQueries:median(queries),restoreMs:median(latencies),controls:document.querySelectorAll(marker).length};
`;
export async function benchmark({
  js,
  command,
  navigate,
  cases,
  script,
  label,
}) {
  for (const site of ["x", "reddit", "instagram", "pinterest"]) {
    const c = cases.find((v) => v.site === site);
    const mounts = [];
    for (let i = 0; i < 5; i++) {
      await navigate();
      mounts.push(await js(setup(script, c.host, c.html)));
    }
    const mountMs = mounts.sort((a, b) => a - b)[2];
    const result = await js("return (async()=>{" + feed + "})()");
    assert.equal(result.controls, 150);
    if (label === "current") {
      assert.equal(result.scrollQueries, 0, site + " rescanned on scroll");
      assert.ok(result.updateQueries < 20, site + " rescanned unrelated cards");
    }
    console.log(label, site, JSON.stringify({ mountMs, ...result }));
  }
  const gallery = `<article><div role="group" id="bench-counts" style="display:flex;height:40px;align-items:center"></div>
  ${Array.from({ length: 9 }, (_, i) => '<img src="https://pbs.twimg.com/media/file' + i + '.jpg" width="15" height="15">').join("")}</article>`;
  const trials = [];
  for (let i = 0; i < 3; i++) {
    await navigate();
    await js(setup(script, "x.com", gallery, 1));
    const pos = await js(
      `const r=document.querySelector("[data-social-download]").getBoundingClientRect();window.start=performance.now();return {x: Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}`,
    );
    await command("/actions", {
      actions: [
        {
          type: "pointer",
          id: "mouse",
          actions: [
            { type: "pointerMove", duration: 0, ...pos },
            { type: "pointerDown", button: 0 },
            { type: "pointerUp", button: 0 },
          ],
        },
      ],
    });
    const ms = await js(
      `return (async()=>{while(window.transfers<9 && performance.now()-window.start<5000)await new Promise(r=>setTimeout(r,4));return window.transfers===9?Math.round(window.doneAt-window.clickedAt):null})()`,
    );
    assert.ok(ms);
    trials.push(ms);
  }
  console.log(
    label,
    "9 simulated files",
    trials.sort((a, b) => a - b)[1],
    "ms",
  );
}
