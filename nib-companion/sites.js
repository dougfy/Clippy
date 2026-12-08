export const SCRIPT_PREFIX = "nib:";

// Hostname-only key/pattern; match patterns ignore ports.
export function siteFromUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname || u.hostname.includes("*")) return null;
    return {
      key: `${u.protocol}//${u.hostname}`,
      pattern: `${u.protocol}//${u.hostname}/*`,
    };
  } catch {
    return null;
  }
}
