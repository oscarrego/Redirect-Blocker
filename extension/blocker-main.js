(() => {
  const key = Symbol.for("redirectBlockerMain");
  if (globalThis[key]) return;
  globalThis[key] = true;
  let host = location.hostname;
  const apply = e => { host = typeof e.detail === "string" ? e.detail : null; };
  window.addEventListener("rb-config",apply);
  window.dispatchEvent(new Event("rb-request"));
  function allowed(raw) {
    if (!host) return true;
    try {
      const u = new URL(raw,location.href);
      return ["http:","https:"].includes(u.protocol) &&
        (u.hostname===host || u.hostname.endsWith("."+host));
    } catch { return false; }
  }
  const originalOpen = window.open;
  window.open = function(url,...args) {
    if (host && (!url || !allowed(url))) return null;
    return originalOpen.call(this,url,...args);
  };
  const checkLink = e => {
    const a=e.composedPath().find(n=>n instanceof HTMLAnchorElement);
    if (host && a && !a.href.toLowerCase().startsWith("javascript:") && !allowed(a.href)) {
      e.preventDefault(); e.stopImmediatePropagation();
    }
  };
  document.addEventListener("click",checkLink,true);
  document.addEventListener("auxclick",checkLink,true);
  document.addEventListener("submit",e=>{
    if (host && e.target instanceof HTMLFormElement && !allowed(e.target.action)) {
      e.preventDefault(); e.stopImmediatePropagation();
    }
  },true);
  if (window.navigation) navigation.addEventListener("navigate",e=>{
    if (host && e.cancelable && !allowed(e.destination.url)) e.preventDefault();
  });
})();
