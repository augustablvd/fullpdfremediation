// Demo only: on your own computer the quote funnel lives on a "second domain". The demo
// server answers on both localhost and 127.0.0.1, which browsers treat as separate sites with
// separate cookies, so following a quote link shows LiftLab handing the visitor across domains.
// When the demo is shared (a tunnel or a server), links stay on the same address: a viewer's
// own localhost is their computer, not this demo.
(function () {
  var h = location.hostname;
  if (h !== "localhost" && h !== "127.0.0.1") return;
  var other = h === "127.0.0.1" ? "localhost" : "127.0.0.1";
  var base = location.protocol + "//" + other + (location.port ? ":" + location.port : "") + "/demo/";
  document.querySelectorAll("a[data-funnel]").forEach(function (a) { a.href = base + a.getAttribute("data-funnel"); });
})();
