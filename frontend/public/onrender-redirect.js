// The site lives on www.talk2doc.online; send anyone who reaches the leftover
// Render address there, keeping the page they asked for. A file rather than
// an inline script so the Content-Security-Policy (render.yaml) needn't allow
// inline scripts.
if (location.hostname.endsWith(".onrender.com")) {
  location.replace("https://www.talk2doc.online" + location.pathname + location.search + location.hash);
}
