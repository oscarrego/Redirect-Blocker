(() => {
  const key = Symbol.for("redirectBlockerBridge");
  if (globalThis[key]) return;
  globalThis[key] = true;
  let host = null;
  const publish = () => window.dispatchEvent(new CustomEvent("rb-config",{detail:host}));
  async function refresh() {
    const s=await chrome.storage.local.get({enabled:true,sites:["7movies.la"]});
    host=s.enabled ? s.sites.filter(h=>location.hostname===h || location.hostname.endsWith("."+h))
      .sort((a,b)=>b.length-a.length)[0] || null : null;
    publish();
  }
  window.addEventListener("rb-request",publish);
  chrome.storage.onChanged.addListener((c,area)=>{
    if (area==="local" && (c.enabled || c.sites)) refresh();
  });
  refresh();
})();
