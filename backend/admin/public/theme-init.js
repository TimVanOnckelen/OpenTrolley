/* eslint-disable */
// Apply a stored light/dark choice before first paint to avoid a theme flash.
// External file: the server's CSP forbids inline scripts.
try {
  var t = localStorage.getItem("opentrolley.theme");
  if (t === "light" || t === "dark")
    document.documentElement.setAttribute("data-theme", t);
} catch (e) {}
