// Apply a stored light/dark choice before first paint to avoid a theme flash.
// External file so the strict CSP (script-src 'self') does not block it.
try {
  var t = localStorage.getItem("opentrolley.theme");
  if (t === "light" || t === "dark")
    document.documentElement.setAttribute("data-theme", t);
} catch (e) {}
