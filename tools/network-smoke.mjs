import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fixtures } from "../test/network-fixtures.js";
import { domains } from "../src/sites.js";
import { glyphs } from "../src/icon.js";

const samples = {
  ...fixtures,
  x: ["article", "pbs.twimg.com/media/example.jpg"],
  reddit: ['shreddit-post post-type="image"', "i.redd.it/example.png"],
  instagram: ["article", "scontent.cdninstagram.com/post.jpg"],
  pinterest: ['div data-test-id="pin"', "i.pinimg.com/originals/a/img.jpg"],
};

function markup(site, tag, url, wrap) {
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
  const row = `<div id="toolbar" role="group" class="status__action-bar">
    <button data-testid="reply" aria-label="Like"></button>
    <span><button aria-label="Reply"><svg aria-label="Comment" width="20" height="20"></svg></button></span>
  </div>`;
  const card = (html) =>
    `<${tag} style="display:block">${html}</${tag.split(" ")[0]}>`;
  // Exercise the real ancestor relationships that used to leave tiles bare.
  if (site === "tenor" || site === "deviantart")
    return `<div class="tile"><div>${card(media)}</div></div>`;
  if (site === "imgur")
    return `<a class="Post-item tile" style="height:210px">${media}<p>Caption</p></a>`;
  if (site === "lemmy")
    return card(
      `<button class="thumbnail"><img width="80" height="80" src="${url}"></button><div class="post-actions" id="toolbar"><a href="/post/1">Comments</a></div>`,
    );
  if (site === "reddit")
    return card(`<div slot="post-media-container">${media}</div>`);
  if (site === "unsplash")
    return card(media + row.replace("status__action-bar", "leftActions-test"));
  if (site === "x" || site === "instagram") return card(media + row);
  if (site === "pinterest")
    return `<div class="tile" data-test-id="pin"><a href="https://www.pinterest.com/pin/123/"></a>${media}</div>`;
  return card(`<header>${wrapped}</header>
    <div class="tile">
      <div style="position:relative;width:100%;height:100%;z-index:2">${wrapped}</div>
      ${overlay}
    </div>${row}`);
}

function facebookLayouts(url) {
  const actions = `<div id="toolbar" style="--secondary-icon:rgb(101,104,108)">
    <div><div role="button">Like</div></div>
    <div><div role="button">Comment</div></div>
  </div>`;
  const image = `<img width="180" height="145" src="${url}">`;
  return [
    [
      `<div role="article">
      <a href="/photo/?fbid=1">${image}</a>
      <div style="display:flex">
        <div role="button"><span>32</span><i data-visualcompletion="css-img"></i></div>
        <div role="button"><span>1K</span><i data-visualcompletion="css-img"></i></div>
      </div>
      <div role="article">${actions.replace("toolbar", "nested")}</div>
      ${actions}
    </div>`,
      "toolbar",
    ],
    [
      `<main role="main"><div data-pagelet="MediaViewerPhoto">${image}</div></main>
      <aside role="complementary">${actions}</aside>`,
      "toolbar",
    ],
    [
      `<div data-pagelet="ProfileTilesFeed_1">
      <a id="small" href="/photo/?fbid=1" style="display:block;position:relative;width:107px;height:107px">
        <img width="107" height="107" src="${url}">
      </a>
    </div>`,
      "small",
    ],
    [
      `<div data-pagelet="ProfileAppSection_0">
      <a id="photo" class="tile" href="/photo.php?fbid=1">${image}</a>
      <a href="/profile.php?id=2">${image}</a>
    </div>`,
      "photo",
    ],
  ];
}

// Execute the real bundle in local frames. Block all media requests and
// intercept the save message before it reaches the download manager.
export async function checkNetworks(js) {
  const bundle = await readFile("dist/firefox/content.js", "utf8");
  assert.deepEqual(Object.keys(samples).sort(), Object.keys(domains).sort());
  for (const [site, [tag, path, wrap]] of Object.entries(samples)) {
    const url = "https://" + path;
    const layouts = [[markup(site, tag, url, wrap)]];
    if (site === "facebook") layouts.push(...facebookLayouts(url));
    for (const [body, expectedParent] of layouts) {
      const response = await js(`
      const frame=document.createElement("iframe");
      frame.height=460;
      document.body.replaceChildren(frame);
      const doc=frame.contentDocument;
      doc.head.innerHTML='<meta http-equiv="Content-Security-Policy" content="default-src \\'none\\'; style-src \\'unsafe-inline\\'">';
      doc.body.className="emoji_image";
      doc.body.innerHTML=${JSON.stringify(body)};
      const css=doc.createElement("style");
      css.textContent="figure{margin:0}.tile{display:block;position:relative;width:180px;height:145px} #toolbar{display:flex;height:32px;align-items:center}";
      doc.head.append(css);
      const post=doc.querySelector("shreddit-post");
      if (post) {
        const shadow=post.attachShadow({mode:"open"});
        shadow.innerHTML='<slot name="post-media-container"></slot><div style="display:flex;height:32px"><slot name="action-row-whitespace"></slot></div>';
      }
      // Retain test-only references to this frame's closed shadow roots.
      const roots=new WeakMap(), proto=frame.contentWindow.Element.prototype;
      const attach=proto.attachShadow;
      proto.attachShadow=function(options){
        const root=attach.call(this,options);
        roots.set(this,root);
        return root;
      };
      let handler, selected;
      const runtime={id:"local",onMessage:{addListener(f){handler=f}},sendMessage({post}){selected=post;return {saved:1}}};
      ((window,document,location,browser)=>{${bundle}})(
        frame.contentWindow,doc,{href:"https://${domains[site][0]}/"},{runtime}
      );
      const send=message=>handler(message,{id:"local"});
      return (async()=>{
        for(const width of [620,320]){
          frame.width=width;
          doc.body.style.background=width===620?"white":"black";
          doc.body.style.color=width===620?"black":"white";
          const peer=doc.querySelector("#toolbar svg");
          if(peer)peer.style.color=width===620?"rgb(75,100,125)":"rgb(180,200,220)";
          const {posts}=await send({type:"list"});
          const buttons=doc.querySelectorAll("[data-social-download]");
          if(posts.length!==1||buttons.length!==1)return [width,posts.length,buttons.length];
          const host=buttons[0],root=roots.get(host),svg=root.querySelector("svg");
          const b=svg.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
          if(!svg.checkVisibility({opacityProperty:true,visibilityProperty:true})||
             root.querySelector("path").getAttribute("d")!==${JSON.stringify(glyphs.ready)} ||
             b.width<14 || b.width>26 || x<14 || x>width-14 ||
             ![-9,0,9].every(dx=>doc.elementFromPoint(x+dx,y)===host))return [width,"hidden, clipped or covered"];
          const row=host.parentElement;
          if(${Boolean(expectedParent)} && row.id!==${JSON.stringify(expectedParent || "")})
            return [width,"wrong container",row.id];
          if(row.id==="toolbar"){
            const r=row.getBoundingClientRect();
            if(r.height!==32||Math.abs(y-r.y-r.height/2)>1)return [width,"misaligned"];
            // Let the button finish transitioning to the new theme color.
            for(const animation of root.querySelector("button").getAnimations())animation.finish();
            if(host.dataset.socialDownload==="facebook" && getComputedStyle(svg).color!=="rgb(101, 104, 108)")
              return [width,"Facebook theme mismatch"];
            if(host.hasAttribute("data-feed-action")&&row.querySelector("svg")&&
               (b.width!==20||getComputedStyle(svg).color!==getComputedStyle(peer).color))return [width,"style mismatch"];
          }
          if(width===620){
            host.remove();
            for(let i=0;i<30&&!doc.querySelector("[data-social-download]");i++)
              await new Promise(resolve=>setTimeout(resolve,25));
            if(!doc.querySelector("[data-social-download]"))return [width,"not restored"];
          }
          else await send({type:"save",ids:posts.map(p=>p.uid)});
        }
        return [selected?.site,selected?.items.length,selected?.items[0].urls.includes(${JSON.stringify(url)})];
      })();
    `);
      assert.deepEqual(response, [site, 1, true], site);
    }
  }
  console.log(
    "Passed: icon visibility, alignment, remount and save messages at two widths for",
    Object.keys(samples).length,
    "site fixtures",
  );
}
