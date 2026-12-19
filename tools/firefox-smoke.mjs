// Run the built userscript in a fresh Firefox profile with local, offline posts.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { createServer as httpServer } from "node:http";

const script = await readFile("social-downloads.user.js", "utf8");
const cases = [
  ...["cardView", "compactView"].map((slot) => ({
    site: "reddit",
    host: "www.reddit.com",
    slot,
    html: `<shreddit-post id="t3_1yl7fd5" ${slot === "compactView" ? 'view-type="compactView"' : ""} style="display:block" post-type="image" content-href="https://i.redd.it/jt9hyb0cgn7i1.png">
   <div slot="post-media-container"><img width="240" height="176" src="https://preview.redd.it/cascade-v0-jt9hyb0cgn7i1.png?width=640"></div></shreddit-post>`,
  })),
  {
    site: "x",
    host: "x.com",
    html: `<article style="padding:24px"><a href="/name/status/123456"></a>
 <img src="https://pbs.twimg.com/media/photo.jpg" width="200" height="125">
 <div role="group" style="display:flex;align-items:center;height:22px">
 <button data-testid="reply">Reply</button>
 <div aria-label="Explain this post"><svg width="20" height="20"></svg></div>
 <div data-testid="bookmark"><svg width="20" height="20"></svg></div></div></article>`,
  },
  {
    site: "instagram",
    host: "www.instagram.com",
    html: `<article>
 <img src="https://scontent.cdninstagram.com/photo.jpg" width="180" height="145">
 <div role="group" style="display:flex;align-items:center;height:40px"><span><button><svg aria-label="Comment" width="20" height="20"></svg></button></span></div></article>`,
  },
  {
    site: "instagram",
    host: "www.instagram.com",
    html: `<main><div style="display:flex">
      <div><img src="https://scontent.cdninstagram.com/photo.jpg" width="180" height="145"></div>
      <div><img src="https://cdn.fbsbx.com/example.gif" width="140" height="125">
      <div role="group" style="display:flex;height:40px"><span><button><svg aria-label="Comment" width="20" height="20"></svg></button></span></div></div>
    </div></main>`,
  },
  {
    site: "pinterest",
    host: "www.pinterest.com",
    html: `<div data-test-id="pin" style="position:relative;width:180px;height:145px"><a href="https://www.pinterest.com/pin/123/"></a>
 <img width="180" height="145" src="https://i.pinimg.com/736x/ab/cd/test.jpg"></div>`,
  },
];
const web = httpServer((_req, res) => {
  res.writeHead(200, {
    "Content-Type": "text/html",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
  });
  res.end("<!doctype html><body></body>");
});
web.listen(0, "127.0.0.1");
await once(web, "listening");
const socket = createServer();
socket.listen(0, "127.0.0.1");
await once(socket, "listening");
const { port } = socket.address();
await new Promise((resolve) => socket.close(resolve));
const driver = spawn(
  process.env.GECKODRIVER || "geckodriver",
  ["--port", String(port)],
  { stdio: "ignore" },
);
await once(driver, "spawn");
const dir = await mkdtemp(join(tmpdir(), "social-downloads-"));
let session;
async function command(route, payload, method = payload ? "POST" : "GET") {
  const res = await fetch(
    "http://127.0.0.1:" + port + (session ? "/session/" + session : "") + route,
    {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30000),
    },
  );
  const { value } = await res.json();
  if (!res.ok) throw new Error(value.message);
  return value;
}
const js = (script) => command("/execute/sync", { script, args: [] });

async function until(read, description) {
  for (let pass = 0; pass < 80; pass++) {
    const result = await read();
    if (result) return result;
    await wait(250);
  }
  throw Error("Timed out waiting for " + description);
}
try {
  await until(() => command("/status").catch(() => null), "geckodriver");
  const started = await command("/session", {
    capabilities: {
      alwaysMatch: {
        browserName: "firefox",
        pageLoadStrategy: "none",
        "moz:firefoxOptions": {
          args: ["-headless", "-width", "1440", "-height", "1024"],
          prefs: {
            "browser.download.dir": dir,
            "browser.download.folderList": 2,
            "browser.download.useDownloadDir": true,
          },
        },
      },
    },
  });
  session = started.sessionId;
  console.log("Firefox", started.capabilities.browserVersion);
  for (const [i, c] of cases.entries()) {
    await command("/url", {
      url: "http://127.0.0.1:" + web.address().port + "/test" + i,
    });
    await until(
      () =>
        js(
          "return location.pathname==='/test" + i + "' && !!document.body",
        ).catch(() => false),
      "fixture",
    );
    const attr = "[data-social-download]";
    await js(`
      document.body.innerHTML=${JSON.stringify(c.html)};
      const post=document.querySelector("shreddit-post");
      if(post){
        const root=post.attachShadow({mode:"open"});
        const slot=post.hasAttribute("view-type")?"action-bar-ad-cta":"action-row-whitespace";
        root.innerHTML='<slot name="post-media-container"></slot><div style="display:flex;align-items:center;gap:12px;height:38px"><button>Votes</button><slot name="'+slot+'"></slot></div>';
      }
      const row=document.querySelector('[role=group]');
      if(row)window.originalHeight=row.offsetHeight;
      const url="https://"+${JSON.stringify(c.host)}+"/";
      const db={};
      window.saved=[];
      window.roots=new WeakMap();
      const attach=Element.prototype.attachShadow;
      Element.prototype.attachShadow=function(opts){
        const root=attach.call(this,opts);window.roots.set(this,root);return root;
      };
      ((location,GM_registerMenuCommand,GM_getValue,GM_setValue,GM_xmlhttpRequest,GM_download)=>{
        ${script}
      })(new URL(url),(_,open)=>window.openPanel=open,(k,d)=>db[k]??d,(k,v)=>db[k]=v,
          o=>o.onload({status:200,responseHeaders:"Content-Type: image/png"}),
          o=>{window.saved.push(o.name);o.onload()});
    `);
    const position = () =>
      js(`
      const hosts=document.querySelectorAll("${attr}");
      if(hosts.length!==1)return;
      const h=hosts[0],r=h.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      const row=document.querySelector('[role=group]');
      if(row && (row.offsetHeight!==window.originalHeight || h.parentElement!==row))return;
      if(h.slot && (!h.assignedSlot || Math.abs(r.right+12-h.assignedSlot.parentElement.querySelector("button").getBoundingClientRect().left)>1))return;
      const svg=window.roots.get(h).querySelector("svg");
      if(svg.clientWidth<14||![-10,0,10].every(dx=>document.elementFromPoint(x+dx,y)===h))return;
      return {x:Math.round(x),y:Math.round(y)};
    `);
    await until(position, c.host + " initial placement");
    await js(`document.querySelector("${attr}").remove()`);
    const point = await until(position, c.host + " remount");
    await command("/actions", {
      actions: [
        {
          type: "pointer",
          id: "mouse",
          parameters: { pointerType: "mouse" },
          actions: [
            { type: "pointerMove", duration: 50, ...point },
            { type: "pointerDown", button: 0 },
            { type: "pointerUp", button: 0 },
          ],
        },
      ],
    });
    await until(() => js("return window.saved.length===1"), "save");
    const result = await js(`
      window.openPanel();
      const root=window.roots.get(document.querySelector("[data-social-download-panel]"));
      return [window.saved[0].split("/")[0],root.querySelector("dialog").open,root.querySelectorAll(".entry").length];
    `);
    assert.deepEqual(result, [c.site, true, 1]);
    console.log(
      "Passed",
      c.site,
      c.slot || "",
      "placement, recovery, trusted click and panel",
    );
  }
} finally {
  if (session) await command("", undefined, "DELETE").catch(() => {});
  driver.kill();
  web.close();
  await rm(dir, { recursive: true, force: true });
}
