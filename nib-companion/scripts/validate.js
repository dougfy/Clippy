// Static checks for manifest, referenced files, and privacy-sensitive code patterns.
// Run: node scripts/validate.js
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const errors = [];
const fail = (msg) => errors.push(msg);

const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));

if (manifest.manifest_version !== 3) fail("manifest_version must be 3");

const ALLOWED_PERMISSIONS = ["activeTab", "scripting", "storage", "offscreen"];
for (const p of manifest.permissions ?? []) {
  if (!ALLOWED_PERMISSIONS.includes(p)) fail(`Unexpected permission: ${p}`);
}
if (manifest.host_permissions?.length) fail("host_permissions must be empty (use optional_host_permissions)");
if (manifest.content_scripts?.length) fail("No static content_scripts; sites are registered at runtime");
if (manifest.web_accessible_resources?.length) fail("web_accessible_resources must not be set");
if (manifest.externally_connectable) fail("externally_connectable must not be set");

const ALLOWED_OPTIONAL = ["http://*/*", "https://*/*"];
for (const h of manifest.optional_host_permissions ?? []) {
  if (!ALLOWED_OPTIONAL.includes(h)) fail(`Unexpected optional host permission: ${h}`);
}

const referenced = [
  manifest.background?.service_worker,
  manifest.action?.default_popup,
  manifest.options_ui?.page,
  ...Object.values(manifest.icons ?? {}),
  ...Object.values(manifest.action?.default_icon ?? {}),
  "content.js",
  "animations.js",
  "popup.js",
  "popup.css",
  "sites.js",
  "audio.html",
  "audio.js",
].filter(Boolean);
for (const f of new Set(referenced)) {
  if (!fs.existsSync(path.join(root, f))) fail(`Missing file: ${f}`);
}

// Nothing in the extension may read page content or talk to the network.
const FORBIDDEN = [
  [/\bfetch\s*\(/, "network call (fetch)"],
  [/XMLHttpRequest|WebSocket|sendBeacon/, "network API"],
  [/document\.body|document\.forms|document\.cookie/, "page DOM/cookie access"],
  [/innerText|innerHTML|outerHTML/, "page/HTML text access"],
  [/querySelector|getElementsBy|getSelection/, "page DOM query"],
  [/localStorage|sessionStorage|indexedDB/, "web storage"],
  [/\beval\s*\(|new Function\s*\(/, "dynamic code execution"],
  [/chrome\.(tabs\.captureVisibleTab|cookies|history|webRequest)/, "sensitive API"],
];
for (const f of ["background.js", "content.js", "popup.js", "sites.js", "audio.js"]) {
  const src = fs.readFileSync(path.join(root, f), "utf8").replace(/\/\/.*$/gm, "");
  for (const [re, label] of FORBIDDEN) {
    if (re.test(src)) fail(`${f}: forbidden ${label}`);
  }
}

if (errors.length) {
  console.error("Validation failed:\n- " + errors.join("\n- "));
  process.exit(1);
}
console.log("OK: manifest and privacy checks passed.");
