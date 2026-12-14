/*! LiftLab element picker — click elements on your live site to create click goals. */
(function () {
  "use strict";
  var script = document.currentScript;
  var token = (script && script.src.match(/token=([\w-]+)/) || [])[1];
  var endpoint = script ? script.src.replace(/\/s\/picker\.js.*$/, "") : "";
  if (!token) return;
  var picked = [];

  var css = document.createElement("style");
  css.textContent =
    ".ll-pk-hl{outline:2px solid #7c3aed!important;outline-offset:2px!important;cursor:crosshair!important}" +
    ".ll-pk-sel{outline:3px solid #16a34a!important;outline-offset:2px!important}" +
    "#ll-pk-bar{position:fixed;z-index:2147483647;top:0;left:0;right:0;background:#1e1b4b;color:#fff;" +
    "font:13px/1.4 system-ui,sans-serif;padding:10px 14px;display:flex;gap:12px;align-items:center;box-shadow:0 2px 12px rgba(0,0,0,.3)}" +
    "#ll-pk-bar button{background:#7c3aed;color:#fff;border:0;border-radius:6px;padding:6px 12px;cursor:pointer;font:inherit}" +
    "#ll-pk-bar code{background:#312e81;padding:2px 6px;border-radius:4px;max-width:45vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:inline-block;vertical-align:middle}";
  document.head.appendChild(css);

  var bar = document.createElement("div");
  bar.id = "ll-pk-bar";
  bar.innerHTML = "<b>LiftLab picker</b><span>Click any element to track it. Hold <kbd>Alt</kbd> to click through normally.</span>" +
    "<code id='ll-pk-last'>nothing selected</code><span id='ll-pk-count'>0 picked</span>" +
    "<button id='ll-pk-done' style='margin-left:auto'>Done</button>";
  document.body.appendChild(bar);
  document.body.style.marginTop = "48px";

  function selectorFor(el) {
    if (el.id && !/\d{3,}|:/.test(el.id)) return "#" + CSS.escape(el.id);
    var attrs = ["data-testid", "data-test", "data-cy", "name", "aria-label"];
    for (var i = 0; i < attrs.length; i++) {
      var v = el.getAttribute(attrs[i]);
      if (v) {
        var s = el.tagName.toLowerCase() + "[" + attrs[i] + "=\"" + v.replace(/"/g, '\\"') + "\"]";
        if (document.querySelectorAll(s).length === 1) return s;
      }
    }
    var parts = [], node = el;
    while (node && node.nodeType === 1 && node !== document.body) {
      var part = node.tagName.toLowerCase();
      if (node.id && !/\d{3,}|:/.test(node.id)) { parts.unshift("#" + CSS.escape(node.id)); break; }
      var cls = [].slice.call(node.classList).filter(function (c) { return !/^ll-pk|\d{3,}|^(is-|has-|active|hover|focus)/.test(c); }).slice(0, 2);
      if (cls.length) part += "." + cls.map(function (c) { return CSS.escape(c); }).join(".");
      var parent = node.parentElement;
      var candidate = [part].concat(parts).join(" > ");
      try { if (document.querySelectorAll(candidate).length === 1) return candidate; } catch (e) {}
      if (parent) {
        var same = [].filter.call(parent.children, function (s) { return s.tagName === node.tagName; });
        if (same.length > 1) part += ":nth-of-type(" + (same.indexOf(node) + 1) + ")";
      }
      parts.unshift(part);
      var sel = parts.join(" > ");
      try { if (document.querySelectorAll(sel).length === 1) return sel; } catch (e) {}
      node = parent;
    }
    return parts.join(" > ");
  }

  var hl = null;
  document.addEventListener("mouseover", function (e) {
    if (bar.contains(e.target)) return;
    if (hl) hl.classList.remove("ll-pk-hl");
    hl = e.target; hl.classList.add("ll-pk-hl");
  }, true);

  document.addEventListener("click", function (e) {
    if (bar.contains(e.target) || e.altKey) return;
    e.preventDefault(); e.stopPropagation();
    var el = e.target.closest("a,button,input,select,textarea,label,[role=button]") || e.target;
    var sel = selectorFor(el);
    el.classList.add("ll-pk-sel");
    var item = { selector: sel, text: (el.innerText || el.value || el.alt || "").trim().slice(0, 80),
                 tag: el.tagName.toLowerCase(), url: location.href };
    picked.push(item);
    document.getElementById("ll-pk-last").textContent = sel;
    document.getElementById("ll-pk-count").textContent = picked.length + " picked";
    fetch(endpoint + "/p/" + token, { method: "POST", headers: { "Content-Type": "text/plain" },
      body: JSON.stringify(item), mode: "cors", credentials: "omit" });
  }, true);

  document.getElementById("ll-pk-done").onclick = function () {
    if (window.opener) { try { window.opener.postMessage({ liftlabPicker: token, picked: picked }, "*"); } catch (e) {} }
    window.close();
    bar.innerHTML = "<b>Done.</b>&nbsp;Return to the LiftLab dashboard — your selections are there.";
  };
})();
