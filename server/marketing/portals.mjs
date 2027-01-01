/* What Marketing shows to people without an account in HQ: the tag for the company's
   website, the brief for a creator, and the page of a partner. */

export function esc(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Text as a value in a script of a page. "</script>" in it would end the script. */
const inScript = (text) => JSON.stringify(text).replace(/</g, "\\u003c");

/**
 * The tag for the company's website. It remembers in the browser which ad or partner link
 * somebody came by, for as long as the hub counts it, and tells HQ about clicks and what
 * the website reports.
 *
 * The last link counts, whole: what an earlier one said is not mixed into it. Only coming
 * by a link is a click. Every page that somebody read afterwards used to be one too, for
 * the partner as well.
 */
export function renderPixelJs(hub, origin) {
  return `(function(){
  var HUB=${inScript(hub.id)},API=${inScript(`${origin.replace(/\/$/, "")}/api/v1/marketing`)};
  var KEY="bolster_attr_"+HUB,KEEP=${Number(hub.commissionConfig.cookieWindowDays) || 60}*864e5;
  function read(k){try{return localStorage.getItem(k);}catch(e){return null;}}
  function keep(k,v){try{localStorage.setItem(k,v);}catch(e){}}
  function sid(){var s=read("bolster_sid");if(!s){s="s_"+(window.crypto&&crypto.randomUUID?crypto.randomUUID():Math.random().toString(36).slice(2)+Date.now().toString(36));keep("bolster_sid",s);}return s;}
  var q=new URLSearchParams(location.search),clicks={fbclid:"meta",gclid:"google",ttclid:"tiktok",msclkid:"bing",twclid:"x",li_fat_id:"linkedin"};
  var fresh={utmSource:q.get("utm_source")||"",utmCampaign:q.get("utm_campaign")||"",utmContent:q.get("utm_content")||"",refCode:q.get("ref")||q.get("via")||"",clickId:"",clickSource:""};
  for(var k in clicks){if(q.get(k)){fresh.clickId=q.get(k);fresh.clickSource=clicks[k];break;}}
  var isClick=!!(fresh.utmSource||fresh.refCode||fresh.clickId),attr={};
  if(isClick){attr=fresh;attr.at=Date.now();keep(KEY,JSON.stringify(attr));}
  else{try{attr=JSON.parse(read(KEY)||"{}");}catch(e){}if(!(Date.now()-attr.at<KEEP))attr={};}
  attr.sessionId=sid();
  function send(path,body){
    var text=JSON.stringify(Object.assign({hubId:HUB,pageUrl:location.href},attr,body));
    /* As plain text: a browser asks before it sends JSON to another site, and a beacon does not wait for the answer. */
    if(!(navigator.sendBeacon&&navigator.sendBeacon(API+path,text)))fetch(API+path,{method:"POST",body:text,keepalive:true,mode:"no-cors"}).catch(function(){});
  }
  send("/collect",{eventType:isClick?"click":"pageview"});
  window.bolsterPixel={
    visitor:function(){return attr.sessionId;},
    attribution:function(){return Object.assign({},attr);},
    track:function(eventType,data){send("/collect",Object.assign({},data,{eventType:eventType}));}
  };
})();`;
}

/** The brief of a cut for a creator outside the company, who sends the footage back on the
    same page. Whoever has the link can. */
export function renderCreatorPortalHtml(hub, creative) {
  const uploadUrl = `/api/v1/marketing/public/creative/${encodeURIComponent(creative.shareToken)}/upload`;
  const hooksHtml = (creative.hooks || [])
    .map(
      (h, i) => `
      <div class="card-row">
        <div class="tag">${esc(h.label || `Hook ${i + 1}`)}</div>
        <div class="line">“${esc(h.line || "")}”</div>
        ${h.visual ? `<div class="muted">Visual: ${esc(h.visual)}</div>` : ""}
        ${h.overlay ? `<div class="pill">${esc(h.overlay)}</div>` : ""}
      </div>`,
    )
    .join("");

  const shotsHtml = (creative.shots || [])
    .map(
      (s) => `
      <div class="shot">
        <span class="tc">${esc(s.timecode)}</span>
        <div>
          <div>${esc(s.visual)}</div>
          ${s.notes ? `<div class="muted">${esc(s.notes)}</div>` : ""}
        </div>
      </div>`,
    )
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(creative.code)} · ${esc(creative.title)} — Creator Brief</title>
<style>
  :root{color-scheme:dark light;--bg:#141213;--card:#242123;--sub:#1c1a1b;--line:#3a3537;--ink:#f4f3f4;--muted:#9e979b;--brand:#fbff00;--brand-ink:#141213;--blue:#2b6bff;--ok:#4ade80}
  @media(prefers-color-scheme:light){:root{--bg:#f7f6f3;--card:#ffffff;--sub:#f5f2ed;--line:#e5e3e0;--ink:#1c1a1b;--muted:#6b6467;--brand:#1c1a1b;--brand-ink:#fbff00;--ok:#15803d}}
  *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding:24px 16px}
  .wrap{max-width:720px;margin:0 auto;display:grid;gap:16px}
  .card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:18px}
  .top{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
  h1{margin:4px 0 0;font-size:20px;font-weight:500}
  h2{margin:0 0 10px;font-size:13px;font-weight:500;color:var(--muted)}
  .badge{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;font-size:12px;background:var(--sub);border:1px solid var(--line)}
  .muted{color:var(--muted);font-size:12px}
  .card-row{padding:12px;border-radius:8px;background:var(--sub);border:1px solid var(--line);margin-bottom:8px}
  .tag{font-size:12px;font-weight:500;color:var(--blue);margin-bottom:4px}
  .line{font-size:14px;font-weight:500;margin-bottom:4px}
  .pill{display:inline-block;margin-top:6px;padding:2px 8px;border-radius:6px;font-size:11px;font-weight:500;background:var(--card);border:1px solid var(--line)}
  .shot{display:flex;gap:12px;padding:10px 0;border-bottom:1px solid var(--line)}
  .shot:last-child{border-bottom:0}
  .tc{font-family:ui-monospace,monospace;font-size:12px;color:var(--blue);min-width:78px}
  .drop{display:block;border:1.5px dashed var(--line);border-radius:10px;padding:24px;text-align:center;cursor:pointer;transition:.15s;background:var(--sub)}
  .drop:hover,.drop.over{border-color:var(--blue)}
  .btn{margin-top:12px;display:inline-flex;align-items:center;justify-content:center;padding:9px 16px;border-radius:8px;border:0;font-weight:500;font-size:13px;background:var(--brand);color:var(--brand-ink);cursor:pointer}
  #status{margin-top:10px;font-size:12px}
</style>
</head>
<body>
<div class="wrap">
  <div class="card">
    <div class="top">
      <span class="badge">${esc(hub.name)} · ${esc(creative.code)}</span>
      <span class="badge">${esc((creative.ratios || ["9:16"]).join(" · "))} · ${esc(creative.format)}</span>
    </div>
    <h1>${esc(creative.title)}</h1>
    ${creative.angle ? `<div class="muted" style="margin-top:6px">${esc(creative.angle)}</div>` : ""}
  </div>

  <div class="card">
    <h2>Hooks: the first three seconds. Film each of them</h2>
    ${hooksHtml || '<div class="muted">No hooks yet.</div>'}
  </div>

  <div class="card">
    <h2>Shot list</h2>
    ${shotsHtml || '<div class="muted">No shots yet.</div>'}
  </div>

  <div class="card">
    <h2>Send your footage</h2>
    <div style="display:flex;gap:8px;margin-bottom:10px;align-items:center">
      <label class="muted" for="role">This is</label>
      <select id="role" style="background:var(--sub);color:var(--ink);border:1px solid var(--line);border-radius:6px;padding:4px 8px;font-size:12px">
        <option value="hook">A hook</option>
        <option value="body">The main part</option>
        <option value="cut" selected>A finished cut</option>
        <option value="static">A picture</option>
      </select>
    </div>
    <label class="drop" id="drop">
      <input type="file" id="file" accept="video/mp4,video/quicktime,video/webm,image/png,image/jpeg,image/webp,image/gif" multiple style="display:none" />
      <div style="font-weight:500">Drop videos and pictures here</div>
      <div class="muted" style="margin-top:4px">Up to 200 MB each. They go straight to ${esc(hub.name)}</div>
      <div class="btn">Choose files</div>
    </label>
    <div id="status" class="muted"></div>
  </div>
</div>
<script>
  var drop=document.getElementById("drop"),inp=document.getElementById("file"),st=document.getElementById("status"),roleEl=document.getElementById("role");
  var MOST=200*1024*1024;
  function sendOne(file){
    return fetch(${inScript(uploadUrl)}+"?name="+encodeURIComponent(file.name)+"&role="+roleEl.value,{method:"POST",headers:{"Content-Type":file.type},body:file})
      .then(function(res){return res.json();}).then(function(d){if(!d.ok)throw new Error(d.error||"Upload failed");});
  }
  /* One after the other, so that a dropped line costs one file and not all. */
  function uploadList(fileList){
    var files=Array.prototype.slice.call(fileList||[]),done=0;
    if(!files.length)return;
    if(files.some(function(f){return f.size>MOST;})){st.textContent="Keep each file under 200 MB.";return;}
    st.style.color="";
    function next(){
      if(done===files.length){st.style.color="var(--ok)";st.textContent=done===1?"Sent. Thank you!":"All "+done+" files are sent. Thank you!";return;}
      st.textContent="Sending "+(done+1)+" of "+files.length+"…";
      return sendOne(files[done]).then(function(){done++;return next();});
    }
    next().catch(function(e){st.textContent=files[done].name+" was not sent. "+(e.message||"Check your connection and try again.");});
  }
  inp.onchange=function(){uploadList(inp.files);};
  drop.ondragover=function(e){e.preventDefault();drop.classList.add("over");};
  drop.ondragleave=function(){drop.classList.remove("over");};
  drop.ondrop=function(e){e.preventDefault();drop.classList.remove("over");uploadList(e.dataTransfer.files);};
</script>
</body>
</html>`;
}

const payoutState = (pending, fmt) =>
  !pending
    ? "Payouts are sent after somebody approved them"
    : `${fmt(pending.amountUsd)} ${pending.approved ? "is approved and will be paid" : "waits for approval"}`;

/** What a partner did and is owed, for the partner. Whoever has the link sees it. */
export function renderPartnerPortalHtml(hub, partner) {
  const refLink = `https://${hub.domain}/?ref=${encodeURIComponent(partner.code)}`;
  const fmt = (n) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: hub.currency,
    }).format(Number(n) || 0);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(partner.name)} — ${esc(hub.name)} Partner Portal</title>
<style>
  :root{color-scheme:dark light;--bg:#141213;--card:#242123;--sub:#1c1a1b;--line:#3a3537;--ink:#f4f3f4;--muted:#9e979b;--brand:#fbff00;--brand-ink:#141213;--ok:#4ade80}
  @media(prefers-color-scheme:light){:root{--bg:#f7f6f3;--card:#ffffff;--sub:#f5f2ed;--line:#e5e3e0;--ink:#1c1a1b;--muted:#6b6467;--brand:#1c1a1b;--brand-ink:#fbff00;--ok:#15803d}}
  *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding:24px 16px}
  .wrap{max-width:760px;margin:0 auto;display:grid;gap:16px}
  .card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:18px}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}
  .kpi{background:var(--sub);border:1px solid var(--line);border-radius:10px;padding:14px}
  .k-lbl{font-size:12px;color:var(--muted)}
  .k-val{font-size:22px;font-weight:500;font-variant-numeric:tabular-nums;margin-top:4px}
  .link-box{display:flex;gap:8px;align-items:center;background:var(--sub);border:1px solid var(--line);border-radius:8px;padding:10px 12px}
  .link-box code{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px}
  .btn{padding:7px 14px;border-radius:7px;border:0;font-weight:500;font-size:12px;background:var(--brand);color:var(--brand-ink);cursor:pointer}
  h1{margin:4px 0 0;font-size:20px;font-weight:500}
  .muted{color:var(--muted);font-size:12px}
</style>
</head>
<body>
<div class="wrap">
  <div class="card">
    <div class="muted">${[hub.name, partner.tier].filter(Boolean).map(esc).join(" · ")}</div>
    <h1>${esc(partner.name)}</h1>
    <div class="link-box" style="margin-top:14px">
      <code id="ref">${esc(refLink)}</code>
      <button class="btn" id="copy">Copy link</button>
    </div>
  </div>
  <div class="grid">
    <div class="kpi"><div class="k-lbl">Clicks</div><div class="k-val">${Number(partner.clicks || 0).toLocaleString()}</div></div>
    <div class="kpi"><div class="k-lbl">Payments</div><div class="k-val">${Number(partner.conversions || 0).toLocaleString()}</div></div>
    <div class="kpi"><div class="k-lbl">Sold through you</div><div class="k-val">${fmt(partner.revenueUsd)}</div></div>
    <div class="kpi"><div class="k-lbl">Not paid to you yet</div><div class="k-val" style="color:var(--ok)">${fmt(partner.unpaidCommissionUsd)}</div></div>
  </div>
  <div class="card">
    <div style="font-weight:500">${payoutState(partner.pendingPayout, fmt)}</div>
    <div class="muted">${fmt(partner.paidCommissionUsd)} paid to you so far. Somebody who buys within ${Number(hub.commissionConfig.cookieWindowDays)} days of your link counts.</div>
  </div>
</div>
<script>
  document.getElementById("copy").onclick=function(){
    var b=this;
    navigator.clipboard.writeText(${inScript(refLink)}).then(function(){
      b.textContent="Copied";setTimeout(function(){b.textContent="Copy link";},1500);
    });
  };
</script>
</body>
</html>`;
}
