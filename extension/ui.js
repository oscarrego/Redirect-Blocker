const app = document.getElementById("app");
const isOptions = location.pathname.endsWith("options.html");
if (isOptions) document.body.classList.add("options");
const defaults = {enabled:true,startup:"on",sites:["7movies.la"]};
app.innerHTML = `
<div class="topbar">
  <a class="github" href="https://github.com/oscarrego/Redirect-Blocker" target="_blank" rel="noopener noreferrer" aria-label="GitHub repository" title="GitHub repository">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 .9a11.1 11.1 0 0 0-3.51 21.63c.55.1.76-.24.76-.54v-2.1c-3.1.68-3.75-1.32-3.75-1.32-.5-1.3-1.24-1.64-1.24-1.64-1.02-.7.08-.69.08-.69 1.12.08 1.71 1.15 1.71 1.15 1 1.72 2.62 1.22 3.26.93.1-.73.39-1.22.71-1.5-2.48-.28-5.09-1.24-5.09-5.51 0-1.22.43-2.21 1.14-2.99-.11-.28-.49-1.41.11-2.94 0 0 .94-.3 3.05 1.14a10.6 10.6 0 0 1 5.56 0c2.11-1.44 3.05-1.14 3.05-1.14.6 1.53.22 2.66.11 2.94.71.78 1.14 1.77 1.14 2.99 0 4.28-2.62 5.22-5.11 5.5.4.35.76 1.03.76 2.08v3.1c0 .3.2.65.77.54A11.1 11.1 0 0 0 12 .9Z"/></svg>
  </a>
</div>
<header class="brand">
  <img class="logo" src="logo.svg" alt="">
  <div><h1>Redirect Blocker</h1><p class="muted">Browser protection</p></div>
</header>
<section class="protection">
  <div class="row"><div><h2>Protection</h2><p id="status" class="muted" aria-live="polite"></p></div>
  <button id="toggle" class="switch" role="switch" aria-label="Protection" aria-checked="false"></button></div>
</section>
<section>
  <h2>Saved websites</h2><p class="muted">A saved domain includes all its pages and subdomains.</p>
  <form id="add"><input id="url" aria-label="Website URL" placeholder="https://example.com" required><button>Add</button></form>
  <p id="error" class="error" role="alert"></p><div id="sites"></div>
  <div id="undo-notice" class="undo-notice" hidden><span id="undo-text"></span><button id="undo" class="secondary">Undo</button></div>
</section>
<section>
  <h2>Startup</h2>
  <div class="row"><div><label for="startup">Protection at startup</label><p class="muted">Set the default when the browser opens.</p></div>
  <button id="startup" class="switch" role="switch" aria-label="Protection at startup" aria-checked="false"></button></div>
</section>
<details class="more"><summary>More options</summary>
  <p class="muted">Choose a keyboard shortcut to toggle protection.</p>
  <button id="shortcut" class="secondary">Configure shortcut</button>
  ${isOptions ? "" : '<button id="open" class="secondary">Open settings</button>'}
</details>`;
const el = id => document.getElementById(id);
let state = {...defaults};
let pendingUndo=null;
function startupOn() {
  return state.startup === "remember" ? state.enabled : state.startup === "on";
}
function render() {
  el("toggle").setAttribute("aria-checked",String(isOptions && state.enabled));
  el("startup").setAttribute("aria-checked",String(startupOn()));
  el("status").textContent = state.enabled ? "Checking this site…" : "Protection is off";
  refreshSiteStatus();
  const list = el("sites");
  list.replaceChildren();
  if (!state.sites.length) {
    const empty=document.createElement("p");
    empty.className="muted"; empty.textContent="No websites saved yet."; list.append(empty);
  }
  for (const host of state.sites) {
    const row=document.createElement("div"); row.className="row site";
    const label=document.createElement("span"); label.textContent=host;
    const remove=document.createElement("button"); remove.className="secondary remove";
    remove.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/></svg>'; remove.title="Remove "+host; remove.setAttribute("aria-label","Remove "+host);
    remove.onclick=async()=>{
      const current=await chrome.storage.local.get(defaults);
      const index=current.sites.indexOf(host);
      await chrome.storage.local.set({sites:current.sites.filter(s=>s!==host)});
      pendingUndo={host,index};
      el("undo-text").textContent=host+" removed.";
      el("undo-notice").hidden=false;
    };
    row.append(label,remove); list.append(row);
  }
}
async function refreshSiteStatus() {
  const toggle=el("toggle");
  if (isOptions) {
    el("startup").disabled=false;
    el("startup").setAttribute("aria-checked",String(startupOn()));
    toggle.disabled=false;
    toggle.setAttribute("aria-checked",String(state.enabled));
    el("status").textContent=state.enabled ? "Enabled for saved sites" : "Disabled for saved sites";
    return;
  }
  try {
    const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
    const host=tab?.url ? new URL(tab.url).hostname : "";
    const listed=state.sites.some(s=>host===s || host.endsWith("."+s));
    const active=listed && state.enabled;
    el("startup").disabled=!listed;
    el("startup").setAttribute("aria-checked",String(listed && startupOn()));
    el("startup").title=listed ? "Startup preference for saved sites" : "Startup protection applies only to saved sites";
    toggle.setAttribute("aria-checked",String(active));
    toggle.disabled=!listed;
    toggle.title=listed ? "Toggle protection for saved sites" : "Protection is available on saved sites";
    el("status").textContent=active ? "Active on this site" :
      listed ? "Protection is off" : "Inactive · site not listed";
  } catch {
    toggle.setAttribute("aria-checked","false");
    toggle.disabled=true;
    el("startup").disabled=true;
    el("startup").setAttribute("aria-checked","false");
    el("status").textContent="Inactive on this site";
  }
}function normalize(input) {
  const raw=input.trim();
  const url=new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : "https://"+raw);
  if (!["http:","https:"].includes(url.protocol) || url.username || url.password ||
      !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(url.hostname))
    throw new Error("Enter a valid website domain.");
  return url.hostname.toLowerCase().replace(/^www\./,"");
}
el("add").onsubmit=async e=>{
  e.preventDefault();
  try {
    const host=normalize(el("url").value);
    const current=await chrome.storage.local.get(defaults);
    if (current.sites.includes(host)) throw new Error("This website is already saved.");
    if (current.sites.length>=500) throw new Error("The saved website limit is 500.");
    await chrome.storage.local.set({sites:[...current.sites,host]});
    el("url").value=""; el("error").textContent="";
  } catch(err) { el("error").textContent=err.message || "Enter a valid website URL."; }
};
el("toggle").onclick=async()=>{
  const current=await chrome.storage.local.get(defaults);
  await chrome.runtime.sendMessage({type:"toggle-protection",enabled:!current.enabled});
};
el("startup").onclick=async()=>{
  const current=await chrome.storage.local.get(defaults);
  const on=current.startup==="remember" ? current.enabled : current.startup==="on";
  await chrome.storage.local.set({startup:on ? "off" : "on"});
};
el("undo").onclick=async()=>{
  if (!pendingUndo) return;
  const {host,index}=pendingUndo;
  const current=await chrome.storage.local.get(defaults);
  if (!current.sites.includes(host)) {
    const sites=[...current.sites]; sites.splice(Math.max(0,index),0,host);
    await chrome.storage.local.set({sites});
  }
  pendingUndo=null; el("undo-notice").hidden=true;
};
el("shortcut").onclick=()=>chrome.tabs.create({url:"chrome://extensions/shortcuts"});
if (!isOptions) el("open").onclick=()=>chrome.runtime.openOptionsPage();
chrome.storage.onChanged.addListener((changes,area)=>{
  if (area==="local") {
    for (const [key,change] of Object.entries(changes)) state[key]=change.newValue;
    render();
  }
});
chrome.storage.local.get(defaults).then(s=>{state=s;render();});
