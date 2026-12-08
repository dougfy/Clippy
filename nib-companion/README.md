# Nib Companion

A standalone Chrome (Manifest V3) extension that shows a small animated mascot, "Nib", in the bottom-right corner of sites you choose, including webmail. Nib is an original character. It has an idle bob, blink and antenna wiggle, a click-to-open message bubble, and controls to hide or disable it.

This project is independent of any other application. Everything lives in this folder.

## Privacy and permissions

- Nib **never reads, stores, or interacts with** page text, email, forms, cookies, or user data. It only appends its own element to the page. It makes no network requests.
- The only stored data is a single `enabled` on/off flag in `chrome.storage.local`. The list of enabled sites is held in Chrome's content script registry.
- Permissions requested up front: `activeTab` (reads the URL of the tab when you click the toolbar icon), `scripting` (registers the companion for sites you pick), `storage` (settings), and `offscreen` (plays bundled animation audio from an extension-owned document).
- **No host access is granted at install.** `optional_host_permissions` lets Chrome ask you, one site at a time, when you click "Show Nib on this site". Turning a site off revokes that permission.
- Nib does not appear anywhere until you enable a site.

## Controls

| Control | Where | Effect |
| --- | --- | --- |
| Click Nib | Page | Opens or closes the message bubble (Esc also closes it when focus is in Nib) |
| Next tip | Bubble | Cycles through generic tips (not based on page content) |
| Hide on this page | Bubble | Removes Nib from the current page until it is reloaded |
| Turn off for this site | Bubble or popup | Unregisters Nib for the site and revokes its permission |
| Companion enabled | Popup | Global switch that hides Nib on all enabled sites |
| Play sounds | Popup | Turns animation sound on or off |
| Scold me outside the allowed time | Popup | Off by default. When on, Nib moves to the center of the page and plays `no_no_no` when a page opens outside the allowed window you set (start time and length in minutes, which may cross midnight), then every 5 minutes while the tab is visible. She returns to the corner after the animation. Inside the window she stays quiet. Uses the computer's local time; the window applies to every site where Nib is enabled |
| Remove | Popup site list | Turns Nib off for that site |

Sites are matched per scheme and hostname, so `https://mail.google.com` and `https://www.example.com` are separate entries.

## Load unpacked (testing)

1. Open `chrome://extensions` in Chrome 111 or later.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select this `nib-companion` folder.
4. Pin the extension from the puzzle-piece menu so the icon is visible.
5. Open a normal web page, for example `https://example.com`. Nib should **not** appear yet.
6. Click the Nib toolbar icon, then **Show Nib on this site**, and accept Chrome's permission prompt. Nib appears at once in the bottom-right corner.
7. Click Nib to open the bubble. Try **Next tip**, the close button, and Esc.
8. Click **Hide on this page**. Nib disappears. Reload the page and Nib comes back.
9. In the popup, untick **Companion enabled**. Nib disappears from all tabs. Tick it again and it returns.
10. Click **Turn off for this site** (popup or bubble). Nib disappears, and the site is removed from the list. Reload to confirm it stays gone.
11. For email, open your webmail (for example `https://mail.google.com`), click the toolbar icon, and enable the site the same way. Nib is drawn in its own isolated container and does not touch the message list or compose fields.

Notes:
- Chrome does not allow extensions on `chrome://` pages or the Chrome Web Store. The popup says so on those pages.
- After editing source files, click the reload icon on the extension card in `chrome://extensions`.
- To inspect: right-click the toolbar icon and choose **Inspect popup**, or click **service worker** on the extension card.

## Validation

Requires Node.js 18 or later. There are no dependencies to install.

```sh
npm test
```

This runs:

- `npm run check`: JavaScript syntax checks.
- `npm run validate` (`scripts/validate.js`): confirms Manifest V3, that permissions are limited to `activeTab`, `scripting`, `storage` and `offscreen`, that there are no static `host_permissions` or `content_scripts`, that every referenced file exists, and that no source file uses network APIs, page DOM reads or queries, web storage, cookies, or `eval`.

Manual privacy check: open `chrome://extensions`, click **Details** on Nib Companion, and confirm that **Site access** says "On click" or lists only the sites you enabled.

To regenerate the PNG icons: `npm run icons`.

## Animations from video

Requires `ffmpeg` (`brew install ffmpeg`) and `cwebp` (`brew install webp`). Videos need a plain white or plain neutral gray background and the same resolution. The first frame of `idle` is also the resting figure; without any animations, Nib falls back to a drawn mascot.

1. Put the clips in `Sources/animations/` (next to `nib-companion`), named for when they play:
   - `idle` loops continuously, and pauses while the tab is hidden. It is silent.
   - `no_no_no` plays (with its sound) when you hover on Nib for about a second (at most once a minute), and before **Hide on this page** or **Turn off for this site** take effect. Click Nib during that wait to skip it.
   - `click` plays when Nib is clicked and the bubble opens.
   - Clips keep their audio, converted to a small mono MP3, except those named in `--silent` (default `idle`). The extension plays clip audio from its own offscreen document, so scolds can speak without a prior page click. The **Play sounds** checkbox in the popup turns all sound off.
2. Run `npm run animations`. This keeps every 2nd frame, cuts out the white background, crops all frames to one shared box, and writes `animations.js`.
3. Reload the extension.

Options (after `npm run animations --`):
- `--every N`: keep every Nth frame (default 6). Playback speed is chosen so the clip keeps its real duration, so a larger N means fewer, choppier frames.
- `--fps N`: force the playback speed.
- `--height N`: stored frame height (default 256, shown at half).
- `--max-frames N`: error if a clip has more frames than this (default 300), to keep the file small.
- `--debug-dir DIR`: also writes each sheet on a magenta background so you can check the cutout.

Animations are skipped when the system reduced-motion setting is on. A looping idle keeps its whole sheet decoded in memory (about 25 MB at every 2nd frame) in each tab where Nib is enabled, so use a larger `--every` if you keep many tabs open.

## Files

| File | Purpose |
| --- | --- |
| `manifest.json` | MV3 manifest and permissions |
| `background.js` | Service worker: registers or unregisters the companion for a site |
| `sites.js` | Shared URL-to-site helper |
| `content.js` | The mascot, bubble, and on-page controls (Shadow DOM) |
| `popup.html`, `popup.css`, `popup.js` | Toolbar popup: global switch and per-site management |
| `scripts/validate.js` | Manifest and privacy validation |
| `scripts/make-icons.js` | Generates the icons |
| `animations.js` | Generated animation sprite sheets (empty until you run the animation pipeline) |
| `scripts/build-animations.js` | Video to sprite-sheet pipeline (needs `ffmpeg`) |
| `scripts/lib/image.js` | PNG and background-cutout helpers shared by the asset scripts |
| `icons/` | Toolbar and extension icons |

In `chrome://extensions`, open the Nib Companion card's **Details** page and choose **Extension options** to configure sound and the time window. The same settings are available from the toolbar popup.
