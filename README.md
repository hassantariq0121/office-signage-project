# Office Signage

A tiny self-hosted digital-signage system for an office.

- **HR** opens `/admin`, picks a **site**, and builds that site's looping playlist.
- **Each TV** runs a browser in kiosk mode pointed at `/screen?site=<KEY>` and loops that site's playlist, full screen.
- **Per-site content:** each location has its own playlist; one server drives them all.
- Everything runs on your **LAN/WAN**. No internet, no cloud, no subscription.

Sites are defined in `server.js` (`DEFAULT_SITES`). Defaults: `078` West Texas, `059` Denver, `066` New Mexico.

```
HR browser ──► server laptop (Docker) ──► player PCs behind TVs (kiosk browser → /screen)
```

---

## 1. Run the server (on the Windows laptop)

**One-time setup (do this as `lcladmin`):**

1. Install **Docker Desktop for Windows** → https://www.docker.com/products/docker-desktop/
2. Copy this whole folder onto the laptop (e.g. `C:\signage`).
3. Set the admin password: copy `.env.example` to `.env` and set `SIGNAGE_PASSWORD` in it.
   (`.env` is git-ignored, so your password is never committed.)
   ```powershell
   copy .env.example .env
   notepad .env
   ```
4. Open **PowerShell** in that folder and run:

   ```powershell
   docker compose up -d --build
   ```

That's it. The app is now running and will **auto-start on every boot** (`restart: always`).

**Verify:** open `http://localhost:8080/admin` on the laptop and sign in.

Common commands:

```powershell
docker compose logs -f          # watch logs
docker compose restart          # restart
docker compose down             # stop
docker compose up -d --build    # apply changes / updates
```

Your content and playlist live in the `data\` folder next to the compose file — back that up and you've backed up everything.

---

## 2. Make the laptop a reliable server

- **Static IP** — give the laptop a fixed LAN IP (e.g. `192.168.1.50`) so the players' URL never breaks. Set it in Windows network adapter settings or as a DHCP reservation on your router/firewall.
- **Power settings** — Control Panel → Power Options:
  - On AC: **Sleep = Never**, **Turn off display = Never (or whatever)**, **Hibernate = Never**
  - "When I close the lid" → **Do nothing** (so you can shut the lid and keep serving)
- **Firewall** — allow inbound TCP **8080** so the players can reach it:

  ```powershell
  New-NetFirewallRule -DisplayName "Office Signage" -Direction Inbound -Protocol TCP -LocalPort 8080 -Action Allow
  ```

- **Account** — do the install as `lcladmin`, but for day-to-day the service runs under Docker, so you don't need to stay logged in as admin. Consider a dedicated low-privilege account for signing into the laptop normally.
- Leaving the laptop on AC power means its **battery acts as a mini-UPS** through short outages. Nice bonus for a server.

---

## 3. Set up each TV player

Any device with a browser works (mini PC, Raspberry Pi, Fire Stick). The job is always the same: **boot → launch a browser in kiosk mode at `http://<laptop-ip>:8080/screen` → survive power cuts.**

See **KIOSK-SETUP.md** for copy-paste steps per device type.

---

## What HR does day to day

1. Open `http://<server-ip>:8080/admin`, sign in.
2. **Pick the site** at the top (e.g. West Texas, Denver, New Mexico). Everything below applies to that site only.
3. Upload images, video, or PDFs. A PDF plays one page per slide (each page shows for the "seconds per slide/page" value). Export your slides to PDF and upload that.
4. Reorder with ↑/↓, set per-image/page seconds, delete what's stale.
5. The page also shows the **player URL for that site** — that's what its TVs point at.
6. That site's screens pick up changes automatically within about a minute.

---

## Notes & limits (pilot scope)

- **Single shared login.** One password for the admin area. Separate HR/IT roles can be added later.
- **No HTTPS.** Fine for a trusted LAN. If you ever expose this beyond the LAN, put it behind a reverse proxy with TLS — but you shouldn't expose it.
- **Per-site playlists.** Each site (`078`/`059`/`066`) has its own content; one server drives them all. Add or rename sites in `DEFAULT_SITES` in `server.js`.
- **Content types:** images, video, and PDF. A PDF renders one page per slide in the loop.
