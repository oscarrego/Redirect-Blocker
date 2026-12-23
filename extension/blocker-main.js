(() => {
  const key = Symbol.for("redirectBlockerMain");
  if (globalThis[key]) return;
  globalThis[key] = true;
  let host = location.hostname;
  window.addEventListener("rb-config",e=>{host=typeof e.detail==="string" ? e.detail : null;});
  window.dispatchEvent(new Event("rb-request"));

  function allowed(raw) {
    if (!host) return true;
    try {
      const u=new URL(raw,location.href);
      return ["http:","https:"].includes(u.protocol) &&
        (u.hostname===host || u.hostname.endsWith("."+host));
    } catch { return false; }
  }
  function cancel(e) { e.preventDefault(); e.stopImmediatePropagation(); }
  function otherTarget(target) {
    return !!target && !["_self","_top","_parent"].includes(target.toLowerCase());
  }

  const originalOpen=window.open;
  window.open=function(...args) {
    // A popup can start blank and navigate later. Suppress creation entirely.
    if (host) return null;
    return originalOpen.apply(this,args);
  };

  function checkLink(e) {
    if (!host) return;
    const a=e.composedPath().find(n=>n instanceof HTMLAnchorElement);
    if (!a) return;
    const script=a.href.toLowerCase().startsWith("javascript:");
    if ((!script && !allowed(a.href)) || e.type==="auxclick" ||
        e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) {
      cancel(e); return;
    }
    // Keep same-site links in this tab, including links that redirect later.
    if (otherTarget(a.target || document.querySelector("base[target]")?.target)) a.target="_self";
  }
  window.addEventListener("click",checkLink,true);
  window.addEventListener("auxclick",checkLink,true);

  const anchorClick=HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click=function(...args) {
    if (host) {
      if (!this.href.toLowerCase().startsWith("javascript:") && !allowed(this.href)) return;
      if (otherTarget(this.target)) this.target="_self";
    }
    return anchorClick.apply(this,args);
  };

  function prepareForm(form) {
    if (!host) return true;
    if (!allowed(form.action)) return false;
    if (otherTarget(form.target || document.querySelector("base[target]")?.target)) form.target="_self";
    return true;
  }
  window.addEventListener("submit",e=>{
    if (e.target instanceof HTMLFormElement && !prepareForm(e.target)) cancel(e);
  },true);
  const submit=HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit=function(...args) {
    if (prepareForm(this)) return submit.apply(this,args);
  };

  if (window.navigation) navigation.addEventListener("navigate",e=>{
    if (host && e.cancelable && !allowed(e.destination.url)) e.preventDefault();
  });
})();
