# Clippy

This repository contains **Nib Companion**, a standalone Chrome extension featuring an animated on-page mascot.

## Install in Chrome

1. Open `chrome://extensions` in Chrome 111 or later.
2. Turn on **Developer mode**.
3. Select **Load unpacked** and choose the [`nib-companion/`](nib-companion/) folder (the folder containing `manifest.json`).
4. On a website where you want Nib, click the extension and choose **Show Nib on this site**. Review and approve Chrome's site-access prompt.

The extension does not activate on sites until you enable them. For the full install checklist, controls, privacy details, troubleshooting, and development notes, see [nib-companion/README.md](nib-companion/README.md).

## Validate

Requires Node.js 18 or later; there are no dependencies to install. From this repository's root, run:

```sh
npm --prefix nib-companion test
```