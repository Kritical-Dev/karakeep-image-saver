// Opt-in live test. geckodriver creates a new, temporary Firefox profile.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { checkNetworks } from "./network-smoke.mjs";

const post =
  "https://www.reddit.com/r/Warframe/comments/1yl7fd5/i_went_to_test_new_cascade_its_a_troll_mode/";
const { version } = JSON.parse(await readFile("package.json"));
const xpi = resolve("dist", "social-downloads-" + version + ".xpi");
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

// The signed-out X feed omits Explain. Exercise the bundled content script
// on a local row with the same mix of top-aligned and centered controls.
async function checkXLayout() {
  const content = await readFile("dist/firefox/content.js", "utf8");
  const result = await js(`
    document.body.innerHTML = \`
      <article style="padding:24px">
        <a href="https://x.com/example/status/123"></a>
        <div data-testid="videoPlayer"></div>
        <div role="group" style="display:flex;font-size:15px">
          <button data-testid="reply" style="border:0;padding:0;height:20px">Reply</button>
          <div aria-label="Explain this post" style="display:flex;align-items:start">
            <svg width="20" height="20"></svg>
          </div>
          <div data-testid="bookmark" style="display:flex;align-items:center">
            <svg width="20" height="20"></svg>
          </div>
        </div>
      </article>\`;
    const row = document.querySelector('[role=group]');
    const before = row.offsetHeight;
    ((location, browser) => { ${content} })(
      { href: "https://x.com/" }, { runtime: { onMessage: { addListener() {} } } }
    );
    const center = el => {
      const r = el.getBoundingClientRect();
      return r.y + r.height / 2;
    };
    const [explain, bookmark] = row.querySelectorAll('svg');
    const host = row.querySelector('[data-social-download="x"]');
    const r = host.getBoundingClientRect();
    return {
      growth: row.offsetHeight - before,
      offset: center(bookmark) - center(explain),
      clickable: [-16, 0, 16].every(dy =>
        document.elementFromPoint(r.x + r.width / 2, center(bookmark) + dy) === host)
    };`);
  assert.deepEqual(result, { growth: 0, offset: 0, clickable: true });
  console.log("Passed: X action row height, Explain alignment and click area");
}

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
  const addon = await command("/moz/addon/install", {
    path: xpi,
    temporary: true,
  });
  console.log("Firefox", started.capabilities.browserVersion, addon);
  await checkXLayout();
  await checkNetworks(js);
  await command("/url", { url: post });
  const button = () =>
    js(`const p=document.querySelector('shreddit-post#t3_1yl7fd5');
 if(!p)return null;
 const hosts=p.querySelectorAll("[data-social-download]");
 if(hosts.length!==1)return null;
 const el=hosts[0],row=p.shadowRoot?.querySelector('[data-testid="action-row"]');
 if(!row)return null;
 const b=el.getBoundingClientRect(),box=row.getBoundingClientRect();
 const vote=row.querySelector("button")?.getBoundingClientRect();
 const gap=parseFloat(getComputedStyle(row).columnGap);
 if(!vote||!Number.isFinite(gap)||b.width<30||b.width!==b.height)return null;
 if(Math.abs(b.left-box.left)>1||Math.abs(b.top-vote.top)>1||Math.abs(b.height-vote.height)>1)return null;
 if(Math.abs(vote.left-b.right-gap)>1)return null;
 const x=Math.round(b.x+b.width/2),y=Math.round(b.y+b.height/2);
 return document.elementFromPoint(x,y)===el?{x,y}:null;`);
  await until(
    button,
    "one clickable icon aligned with the vote button and the native row gap",
  );
  await js(
    'document.querySelector("shreddit-post#t3_1yl7fd5 [data-social-download]").remove()',
  );
  await until(button, "the extension to restore the removed control");
  await wait(900);
  const point = await until(button, "settled layout");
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
  const target = join(dir, "reddit");
  const png = await until(async () => {
    const names = await readdir(target).catch(() => []);
    const name = names.find((n) => n.endsWith(".png"));
    if (!name || names.some((n) => n.endsWith(".part"))) return;
    const data = await readFile(join(target, name));
    return data.length > 1000 && data;
  }, "a PNG download");
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(png.readUInt32BE(16), 1883);
  assert.equal(png.readUInt32BE(20), 1064);
  console.log(
    "Passed: action placement, remount, original image download",
    png.length,
    "bytes",
  );
} finally {
  if (session) await command("", undefined, "DELETE").catch(() => {});
  driver.kill();
  await rm(dir, { recursive: true, force: true });
}
