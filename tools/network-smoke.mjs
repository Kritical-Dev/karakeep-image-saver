import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fixtures } from "../test/network-fixtures.js";
import { networks } from "../src/networks.js";

// Run the real bundle in a fresh local frame for each site. Block network
// loads and intercept the save message before it reaches Firefox downloads.
export async function checkNetworks(js) {
  const bundle = await readFile("dist/firefox/content.js", "utf8");
  for (const [site, [tag, path, wrap]] of Object.entries(fixtures)) {
    const url = "https://" + path;
    const media =
      wrap === "video"
        ? `<video width="180" height="145" src="${url}"></video>`
        : `<img width="180" height="145" src="${url}">`;
    const wrapped =
      wrap && wrap !== "video"
        ? `<${wrap}>${media}</${wrap.split(" ")[0]}>`
        : media;
    const overlay =
      site === "telegram"
        ? '<div style="position:absolute;inset:0;z-index:5"></div>'
        : "";
    const body = `<${tag} style="display:block">
      <header>${wrapped}</header>
      <div style="position:relative;width:180px;height:145px">
        <div style="position:relative;width:100%;height:100%;z-index:2">${wrapped}</div>
        ${overlay}
      </div>
      <div id="toolbar" style="display:flex;height:32px" class="status__action-bar">
        <button aria-label="Like"></button><button aria-label="Reply"></button>
      </div>
    </${tag.split(" ")[0]}>`;
    const response = await js(`
      const frame = document.createElement("iframe");
      frame.width=600;frame.height=450;
      document.body.replaceChildren(frame);
      const doc=frame.contentDocument;
      doc.head.innerHTML='<meta http-equiv="Content-Security-Policy" content="default-src \\'none\\'; style-src \\'unsafe-inline\\'">';
      doc.body.className="emoji_image";
      doc.body.innerHTML=${JSON.stringify(body)};
      let handler, selected;
      const runtime = {id:"local",onMessage:{addListener(f){handler=f}},sendMessage({post}){selected=post;return {saved:1}}};
      ((window, document, location, browser) => { ${bundle} })(
        frame.contentWindow,doc,{href:"https://${networks[site].domains[0]}/"},{runtime}
      );
      const send=(message)=>handler(message,{id:"local"});
      return send({type:"list"}).then(async ({posts})=>{
        await send({type:"save",ids:posts.map(p=>p.uid)});
        const buttons=doc.querySelectorAll("[data-social-download]");
        const b=buttons[0]?.getBoundingClientRect();
        const hit=b && doc.elementFromPoint(b.x+b.width/2,b.y+b.height/2)===buttons[0];
        return [posts.length,selected?.site,selected?.items.length,
          selected?.items[0].urls.includes(${JSON.stringify(url)}),buttons.length,hit];
      });
    `);
    assert.deepEqual(response, [1, site, 1, true, 1, true], site);
  }
  console.log(
    "Passed: Firefox post discovery and save messages for",
    Object.keys(fixtures).length,
    "site fixtures",
  );
}
