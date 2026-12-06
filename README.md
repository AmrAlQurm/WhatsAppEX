# WhatsAppEX

A browser extension (Chrome and Firefox builds) that adds a control panel to WhatsApp Web for posting the
same message, with an optional image or video, to a list of groups, and for
auto-replying to incoming messages.

Version 1.12.2

## Read this first: account ban risk

Bulk posting and auto-reply automate a personal WhatsApp account, and WhatsApp
does not allow that.

WhatsApp's own Help Center says:

> Our products are not intended for bulk or automated messaging, both of which
> have always been a violation of our Terms of Service.

Using this extension can get your WhatsApp number restricted or permanently
banned. WhatsApp also states that it takes legal action against those who build
or promote tools used for automated or bulk messaging. You use this extension
entirely at your own risk, and the author accepts no responsibility for a ban,
lost messages, lost contacts or any other damage.

Use it only on your own account, in groups you own or administer, with people
who expect to hear from you. Do not use it to send unsolicited messages.

## Install

It runs on web.whatsapp.com only, on desktop browsers. The repository holds two
builds of the same extension, one per browser. Download this repository (green
**Code** button, then **Download ZIP**) and extract it to a folder you keep.

### Chrome, Edge, Brave and other Chromium browsers

1. Open `chrome://extensions` in the browser.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the `chrome` folder (the one that contains
   `manifest.json`).
4. Open https://web.whatsapp.com and log in by scanning the QR code with your
   phone.
5. The panel appears on the page. If it does not, reload the tab.

To update: replace the files in that folder, then press the reload icon on the
extension card in `chrome://extensions`.

### Firefox (temporary add-on)

Needs Firefox 140 or newer on desktop (142 on Android).

1. Open `about:debugging` in Firefox.
2. Click **This Firefox** on the left.
3. Click **Load Temporary Add-on...** and select the file
   `firefox/manifest.json`.
4. Open https://web.whatsapp.com and log in with the QR code.
5. If the panel does not appear, open the extensions button (puzzle icon) and
   make sure the extension is allowed to access web.whatsapp.com, then reload
   the tab.

A temporary add-on is removed when Firefox closes, so repeat these steps after
each restart. A permanent install needs a copy signed by Mozilla (see
https://extensionworkshop.com/documentation/publish/signing-and-distribution-overview/).
The Firefox build has been checked with Mozilla's `web-ext lint` but has not
been run in a live Firefox yet.

## Folder layout

```
LICENSE
README.md
chrome/
  manifest.json   Chrome / Chromium manifest (Manifest V3)
  content.js      the panel and the posting logic
  panel.css       panel styling
firefox/
  manifest.json   Firefox manifest (Manifest V3, adds the Firefox settings)
  content.js      same code as the Chrome build
  panel.css       same styling as the Chrome build
```

## Using it

- **Auto Post**: choose the groups, write the message, attach media if you want,
  then start. The panel shows progress group by group, and **Stop** cancels the
  run. If a run was interrupted, use the start-from option so groups that
  already received the post are skipped.
- **Auto Reply**: answers incoming messages while it is switched on.

Check the first few groups by hand the first time you use it.

## Author and license

Copyright (c) 2026 AMR AHMED.

Licensed under the MIT License. See [LICENSE](LICENSE) for the full text.
