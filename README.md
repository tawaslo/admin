# Tawaslo Admin · لوحة تحكم تواصلو

The admin site for Tawaslo: customers list, add a customer (code generated automatically), turn a page on/off, edit, retire, and download the sticker (PNG 300 dpi / SVG / QR) — or request the print-shop PDFs.

- **Admin site:** https://tawaslo.github.io/admin/
- **Public site (what the QR opens):** https://tawaslo.github.io/

## How it works
This is a static page — no server, no database. It talks straight to the GitHub API with **your own access token**, which stays in your browser only. Every change is saved as `records/<CODE>.json` in the [`tawaslo.github.io`](https://github.com/tawaslo/tawaslo.github.io) repository, and each save runs the site's *Publish website* action, so the public page updates in about a minute.

## Sign in (once per device)
Create a **fine-grained personal access token** at GitHub → Settings → Developer settings → Fine-grained tokens:
- Resource owner: **tawaslo** · Repository access: **Only select repositories** → `tawaslo.github.io`
- Permissions: **Contents: Read and write**, **Actions: Read and write**

Paste it on the admin sign-in screen. Use "Sign out" on shared devices. If the token leaks, delete it on GitHub — that is the "change password".

## Files
```
index.html            the app shell
css/                  base.css (Tawaslo design tokens, shared with the public site) + admin.css
js/app.js             screens and actions
js/github.js          GitHub API calls (list, save, publish status, sticker workflow)
js/rules.js           the same record rules as the site (tools/lib/data.js)
js/sticker.js         sticker SVG/PNG + QR in the browser
js/sticker-template.js generated from the site's sticker design (tools/gen-sticker-template.js)
js/qrcode.min.js      qrcode 1.5.4 core, bundled for the browser
```
