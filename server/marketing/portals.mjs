/**
 * Public-facing marketing assets served directly by Bolster HQ:
 * 1. First-party tracking pixel JS (`pixel.js`) capturing UTMs, click IDs & `?ref=`
 * 2. Zero-login External UGC Creator Brief & Raw Video Upload Portal
 * 3. Zero-login External Affiliate / Referral Partner Portal
 */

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

/** Lightweight (<2KB) first-party browser attribution pixel for customer domains. */
export function renderPixelJs(hubId, origin) {
  const safeHub = JSON.stringify(String(hubId || ""));
  const safeOrigin = JSON.stringify(String(origin || "").replace(/\/$/, ""));
  return `(function(){
  var HUB=${safeHub},API=${safeOrigin}+"/api/v1/marketing";
  var KEY="bolster_attr_"+HUB;
  function qs(){var o={},p=new URLSearchParams(location.search);p.forEach(function(v,k){o[k]=v;});return o;}
  function sid(){var k="bolster_sid";var s=localStorage.getItem(k);if(!s){s="s_"+Math.random().toString(36).slice(2)+Date.now().toString(36);localStorage.setItem(k,s);}return s;}
  var q=qs(),prev={};
  try{prev=JSON.parse(localStorage.getItem(KEY)||"{}");}catch(e){}
  var clickId=q.fbclid||q.gclid||q.ttclid||q.msclkid||q.twclid||prev.clickId||"";
  var clickSource=q.fbclid?"meta":q.gclid?"google":q.ttclid?"tiktok":q.msclkid?"bing":q.twclid?"x":(prev.clickSource||"");
  var attr={
    sessionId:sid(),
    utmSource:q.utm_source||prev.utmSource||"",
    utmMedium:q.utm_medium||prev.utmMedium||"",
    utmCampaign:q.utm_campaign||prev.utmCampaign||"",
    utmContent:q.utm_content||prev.utmContent||"",
    refCode:q.ref||q.via||prev.refCode||"",
    clickId:clickId,
    clickSource:clickSource,
    landingUrl:prev.landingUrl||location.href
  };
  try{localStorage.setItem(KEY,JSON.stringify(attr));}catch(e){}
  function send(path,body){
    var url=API+path,payload=JSON.stringify(Object.assign({hubId:HUB},attr,body||{}));
    if(navigator.sendBeacon){navigator.sendBeacon(url,new Blob([payload],{type:"application/json"}));}
    else{fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:payload,keepalive:true}).catch(function(){});}
  }
  send("/collect",{eventType:(q.ref||clickId||q.utm_source)?"click":"pageview",pageUrl:location.href});
  window.bolsterPixel={
    attribution:function(){return attr;},
    track:function(eventType,data){
      if(eventType==="purchase"||eventType==="conversion"||eventType==="lead"){
        send("/conversions",Object.assign({eventType:eventType},data||{}));
      } else {
        send("/collect",Object.assign({eventType:eventType},data||{}));
      }
    }
  };
})();`;
}

/** Zero-login UGC Creator Brief + Drag-and-Drop Raw Video Upload Portal. */
export function renderCreatorPortalHtml(hub, creative, origin) {
  const uploadUrl = `${origin.replace(/\/$/, "")}/api/v1/marketing/public/creative/${encodeURIComponent(creative.shareToken)}/upload`;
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
  .drop{border:1.5px dashed var(--line);border-radius:10px;padding:24px;text-align:center;cursor:pointer;transition:.15s;background:var(--sub)}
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
    <h2>Opening 0–3s hooks (film back-to-back)</h2>
    ${hooksHtml || '<div class="muted">No hook lines added yet.</div>'}
  </div>

  <div class="card">
    <h2>Shot list</h2>
    ${shotsHtml || '<div class="muted">No shots added yet.</div>'}
  </div>

  <div class="card">
    <h2>Batch upload raw takes or final cuts</h2>
    <div style="display:flex;gap:8px;margin-bottom:10px;align-items:center">
      <label class="muted" for="role">Slot:</label>
      <select id="role" style="background:var(--sub);color:var(--ink);border:1px solid var(--line);border-radius:6px;padding:4px 8px;font-size:12px">
        <option value="hook">Opening hook take (0–3s)</option>
        <option value="body">Main body / demo take</option>
        <option value="cut" selected>Edited ad cut</option>
        <option value="static">Static graphic variant</option>
      </select>
    </div>
    <label class="drop" id="drop">
      <input type="file" id="file" accept="video/*,image/*" multiple style="display:none" />
      <div style="font-weight:500">Drop multiple MP4 / MOV / PNG files or click to browse</div>
      <div class="muted" style="margin-top:4px">Batch uploads straight into ${esc(creative.code)} in Bolster HQ</div>
      <div class="btn">Choose files</div>
    </label>
    <div id="status" class="muted"></div>
  </div>
</div>
<script>
  var drop=document.getElementById("drop"),inp=document.getElementById("file"),st=document.getElementById("status"),roleEl=document.getElementById("role");
  function readFile(file){
    return new Promise(function(resolve,reject){
      var r=new FileReader();
      r.onload=function(){resolve({filename:file.name,mimeType:file.type||"video/mp4",role:roleEl.value,dataBase64:String(r.result||"").split(",")[1]||""});};
      r.onerror=reject;
      r.readAsDataURL(file);
    });
  }
  function uploadList(fileList){
    var arr=Array.prototype.slice.call(fileList||[]);
    if(!arr.length)return;
    if(arr.some(function(f){return f.size>48*1024*1024;})){st.textContent="Keep each file under 48 MB.";return;}
    st.textContent="Uploading "+arr.length+" file"+(arr.length===1?"":"s")+"…";
    Promise.all(arr.map(readFile)).then(function(files){
      return fetch(${inScript(uploadUrl)},{
        method:"POST",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({files:files})
      });
    }).then(function(res){return res.json();}).then(function(d){
      if(d.ok){
        var count=(d.assets&&d.assets.length)||1;
        st.style.color="var(--ok)";
        st.textContent="Uploaded "+count+" file"+(count===1?"":"s")+" — synced to Bolster HQ.";
      } else {
        st.textContent=d.error||"Upload failed";
      }
    }).catch(function(){st.textContent="Network error uploading files.";});
  }
  inp.onchange=function(){uploadList(inp.files);};
  drop.ondragover=function(e){e.preventDefault();drop.classList.add("over");};
  drop.ondragleave=function(){drop.classList.remove("over");};
  drop.ondrop=function(e){e.preventDefault();drop.classList.remove("over");uploadList(e.dataTransfer.files);};
</script>
</body>
</html>`;
}

/** Zero-login External Affiliate / Referral Partner Portal. */
export function renderPartnerPortalHtml(hub, partner) {
  const refLink = `https://${hub.domain}/?ref=${encodeURIComponent(partner.code)}`;
  const fmt = (n) => `$${Math.round(Number(n) || 0).toLocaleString("en-US")}`;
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
    <div class="muted">${esc(hub.name)} · ${esc(partner.tier)}</div>
    <h1>${esc(partner.name)}</h1>
    <div class="link-box" style="margin-top:14px">
      <code id="ref">${esc(refLink)}</code>
      <button class="btn" id="copy">Copy link</button>
    </div>
  </div>
  <div class="grid">
    <div class="kpi"><div class="k-lbl">Clicks</div><div class="k-val">${Number(partner.clicks || 0).toLocaleString()}</div></div>
    <div class="kpi"><div class="k-lbl">Conversions</div><div class="k-val">${Number(partner.conversions || 0).toLocaleString()}</div></div>
    <div class="kpi"><div class="k-lbl">Attributed revenue</div><div class="k-val">${fmt(partner.revenueUsd)}</div></div>
    <div class="kpi"><div class="k-lbl">Unpaid commission</div><div class="k-val" style="color:var(--ok)">${fmt(partner.unpaidCommissionUsd)}</div></div>
  </div>
  <div class="card">
    <div style="display:flex;justify-content:space-between;align-items:center">
      <div>
        <div style="font-weight:500">Payout status</div>
        <div class="muted">${partner.status === "payout_queued" ? "Queued for finance approval" : "Active — paid monthly after approval"} · Total paid ${fmt(partner.paidCommissionUsd)}</div>
      </div>
      <span class="muted">${Number(hub.commissionConfig?.cookieWindowDays || 60)}-day attribution window</span>
    </div>
  </div>
</div>
<script>
  document.getElementById("copy").onclick=function(){
    navigator.clipboard&&navigator.clipboard.writeText(${inScript(refLink)});
    this.textContent="Copied";
    var b=this;setTimeout(function(){b.textContent="Copy link";},1500);
  };
</script>
</body>
</html>`;
}
