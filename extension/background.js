const defaults = {enabled:true, startup:"on", sites:["7movies.la"]};
let work = Promise.resolve();
function enqueue(task) {
  work = work.then(task).catch(error => console.error("Redirect Blocker:",error));
}
function matches(host,site) { return host === site || host.endsWith("." + site); }
function siteFor(raw,sites) {
  try {
    const u = new URL(raw);
    if (!["http:","https:"].includes(u.protocol)) return null;
    return sites.filter(s=>matches(u.hostname,s)).sort((a,b)=>b.length-a.length)[0] || null;
  } catch { return null; }
}
function belongs(raw,host) { return !!siteFor(raw,[host]); }
async function records() { return (await chrome.storage.session.get("tabs")).tabs || {}; }
async function save(tabs) { await chrome.storage.session.set({tabs}); }
function tabRule(id,record) {
  const action = record.url ? {type:"redirect",redirect:{url:record.url}} : {type:"block"};
  return {id:Number(id)+1,priority:10,action,condition:{
    tabIds:[Number(id)],urlFilter:"|http",resourceTypes:["main_frame"],
    initiatorDomains:[record.host],excludedRequestDomains:[record.host]
  }};
}
async function putRule(id,record) {
  const d = chrome.declarativeNetRequest;
  const old = (await d.getSessionRules()).some(r=>r.id===Number(id)+1);
  await d.updateSessionRules({removeRuleIds:old ? [Number(id)+1] : [],
    addRules:[tabRule(id,record)]});
}
async function forget(id) {
  const tabs = await records();
  delete tabs[id];
  await save(tabs);
  const d = chrome.declarativeNetRequest;
  if ((await d.getSessionRules()).some(r=>r.id===Number(id)+1))
    await d.updateSessionRules({removeRuleIds:[Number(id)+1]});
}
async function returnToSource(id,source) {
  try { await chrome.tabs.remove(Number(id)); } catch {}
  await forget(id);
  if (source !== undefined) {
    try {
      const tab = await chrome.tabs.update(Number(source),{active:true});
      await chrome.windows.update(tab.windowId,{focused:true});
    } catch {}
  }
}
async function sync() {
  const state = await chrome.storage.local.get(defaults);
  const d = chrome.declarativeNetRequest;
  const old = await d.getDynamicRules();
  const earlyRules=state.enabled ? state.sites.map((host,i)=>({
    id:i+1,priority:5,action:{type:"block"},condition:{
      initiatorDomains:[host],excludedRequestDomains:[host],
      urlFilter:"|http",resourceTypes:["main_frame"]
    }
  })) : [];
  await d.updateDynamicRules({removeRuleIds:old.map(r=>r.id),addRules:earlyRules});
  const scripts = await chrome.scripting.getRegisteredContentScripts();
  if (scripts.length) await chrome.scripting.unregisterContentScripts({ids:scripts.map(s=>s.id)});
  if (state.enabled && state.sites.length) {
    const matches = state.sites.map(h=>"*://*."+h+"/*");
    await chrome.scripting.registerContentScripts([
      {id:"blocker-main",matches,js:["blocker-main.js"],world:"MAIN",runAt:"document_start"},
      {id:"blocker-bridge",matches,js:["blocker-bridge.js"],runAt:"document_start"}
    ]);
  }
  const session = await d.getSessionRules();
  await d.updateSessionRules({removeRuleIds:session.map(r=>r.id)});
  const tabs = {};
  if (state.enabled) {
    for (const tab of await chrome.tabs.query({})) {
      const host = siteFor(tab.url,state.sites);
      if (!host || tab.id < 0) continue;
      tabs[tab.id] = {host,url:tab.url};
    }
    const rules = Object.entries(tabs).map(([id,r])=>tabRule(id,r));
    if (rules.length) await d.updateSessionRules({addRules:rules});
  }
  await save(tabs);
  await refreshBadges();
  for (const id of Object.keys(tabs)) {
    try {
      await chrome.scripting.executeScript({target:{tabId:Number(id)},files:["blocker-main.js"],world:"MAIN"});
      await chrome.scripting.executeScript({target:{tabId:Number(id)},files:["blocker-bridge.js"]});
    } catch {}
  }
}
chrome.runtime.onInstalled.addListener(()=>enqueue(async()=>{
  const s=await chrome.storage.local.get({...defaults,startup:"remember"});
  if (s.startup==="remember") await chrome.storage.local.set({startup:s.enabled ? "on" : "off"});
  await sync();
}));
chrome.runtime.onStartup.addListener(()=>enqueue(async()=>{
  const s = await chrome.storage.local.get(defaults);
  if (s.startup !== "remember") await chrome.storage.local.set({enabled:s.startup==="on"});
  await sync();
}));
chrome.storage.onChanged.addListener((c,area)=>{
  if (area==="local" && (c.enabled || c.sites)) enqueue(sync);
});
chrome.webNavigation.onBeforeNavigate.addListener(d=>{
  if (d.frameId!==0 || d.tabId<0) return;
  enqueue(async()=>{
    const s = await chrome.storage.local.get(defaults);
    if (!s.enabled) return;
    const tabs = await records();
    const r = tabs[d.tabId];
    if (r && r.source !== undefined && !belongs(d.url,r.host) && d.url!=="about:blank") {
      let tab;
      try { tab=await chrome.tabs.get(d.tabId); } catch { await forget(d.tabId); return; }
      if (tab.url && tab.url!=="about:blank" && !belongs(tab.url,r.host)) {
        await forget(d.tabId); return;
      }
      await returnToSource(d.tabId,r.source); return;
    }
  });
});
chrome.webNavigation.onCommitted.addListener(d=>{
  if (d.frameId!==0 || d.tabId<0) return;
  enqueue(async()=>{
    const s = await chrome.storage.local.get(defaults);
    if (!s.enabled) return;
    const tabs = await records();
    const host = siteFor(d.url,s.sites);
    if (!host) {
      if (tabs[d.tabId]) await forget(d.tabId);
      return;
    }
    const prior = tabs[d.tabId];
    const record = {...prior,host,url:d.url};
    tabs[d.tabId]=record;
    await save(tabs);
    await putRule(d.tabId,record);
  });
});
function rememberLocation(d) {
  if (d.frameId!==0 || d.tabId<0) return;
  enqueue(async()=>{
    const tabs=await records(), r=tabs[d.tabId];
    if (!r || !belongs(d.url,r.host)) return;
    r.url=d.url;
    await save(tabs);
    await putRule(d.tabId,r);
  });
}
chrome.webNavigation.onHistoryStateUpdated.addListener(rememberLocation);
chrome.webNavigation.onReferenceFragmentUpdated.addListener(rememberLocation);
chrome.webNavigation.onCreatedNavigationTarget.addListener(d=>enqueue(async()=>{
  const tabs=await records(), source=tabs[d.sourceTabId];
  if (!source) return;
  const state=await chrome.storage.local.get(defaults);
  let sourceTab;
  try { sourceTab=await chrome.tabs.get(d.sourceTabId); } catch { return; }
  if (!state.enabled || !siteFor(sourceTab.url,state.sites) || !belongs(sourceTab.url,source.host)) {
    await forget(d.sourceTabId); return;
  }
  const origin=source.source ?? d.sourceTabId;
  if (!belongs(d.url,source.host)) {
    await returnToSource(d.tabId,origin); return;
  }
  tabs[d.tabId]={host:source.host,source:origin};
  await save(tabs);
  await putRule(d.tabId,tabs[d.tabId]);
}));
chrome.webNavigation.onErrorOccurred.addListener(d=>{
  if (d.frameId!==0 || d.tabId<0) return;
  enqueue(async()=>{
    const tabs=await records(), r=tabs[d.tabId];
    if (!r) return;
    let tab;
    try { tab=await chrome.tabs.get(d.tabId); } catch { await forget(d.tabId); return; }
    if (tab.url && !belongs(tab.url,r.host) && tab.url!=="about:blank") {
      await forget(d.tabId); return;
    }
    if (belongs(d.url,r.host)) return;
    if (r.source !== undefined) await returnToSource(d.tabId,r.source);
    else if (r.url) await chrome.tabs.update(d.tabId,{url:r.url});
  });
});
chrome.tabs.onRemoved.addListener(id=>enqueue(()=>forget(id)));

async function changeProtection(enabled) {
  const state=await chrome.storage.local.get(defaults);
  const next=typeof enabled==="boolean" ? enabled : !state.enabled;
  const tabs=await chrome.tabs.query({lastFocusedWindow:true});
  const web=tabs.filter(t=>/^https?:\/\//i.test(t.url || ""));
  const active=web.find(t=>t.active) ||
    web.sort((a,b)=>(b.lastAccessed || 0)-(a.lastAccessed || 0))[0];
  await chrome.storage.local.set({enabled:next});
  await sync();
  if (active && active.id !== undefined) {
    try { await chrome.tabs.reload(active.id); } catch {}
  }
}
chrome.runtime.onMessage.addListener((message,_sender,respond)=>{
  if (message.type!=="toggle-protection") return;
  enqueue(async()=>{
    try { await changeProtection(message.enabled); respond({ok:true}); }
    catch(error) { respond({ok:false,error:String(error)}); }
  });
  return true;
});
chrome.commands.onCommand.addListener(command=>{
  if (command==="toggle-protection") enqueue(()=>changeProtection());
});

async function refreshBadge(tabId) {
  try {
    const tab=await chrome.tabs.get(tabId);
    const s=await chrome.storage.local.get(defaults);
    const active=s.enabled && !!siteFor(tab.url,s.sites);
    await chrome.action.setBadgeBackgroundColor({tabId,color:active ? "#27834a" : "#68727d"});
    await chrome.action.setBadgeText({tabId,text:active ? "ON" : "OFF"});
    await chrome.action.setTitle({tabId,title:active ? "Redirect Blocker: active on this site" : "Redirect Blocker: inactive on this site"});
  } catch {}
}
async function refreshBadges() {
  for (const tab of await chrome.tabs.query({})) if (tab.id >= 0) await refreshBadge(tab.id);
}
chrome.webNavigation.onCommitted.addListener(d=>{
  if (d.frameId===0 && d.tabId>=0) refreshBadge(d.tabId);
});
chrome.tabs.onActivated.addListener(d=>refreshBadge(d.tabId));
chrome.tabs.onUpdated.addListener((id,change)=>{
  if (change.url || change.status==="complete") refreshBadge(id);
});
