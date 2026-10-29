# Player (kiosk) setup

Each TV needs a device that boots straight into a browser locked to its **site's** URL:

```
http://<server-ip>:8080/screen?site=<KEY>
```

Replace `<server-ip>` with the server's static IP (e.g. `10.25.182.71`) and `<KEY>` with the site code:
- West Texas: `http://10.25.182.71:8080/screen?site=078`
- Denver: `http://10.25.182.71:8080/screen?site=059`
- New Mexico: `http://10.25.182.71:8080/screen?site=066`

Point each TV at the URL for the site it lives in.

The goal for every device: **auto-power-on after a power cut → auto-launch the browser in kiosk mode → auto-relaunch if it ever closes.** That way a wall-mounted TV never needs a lift and a maintenance ticket.

---

## Windows mini PC

**1. BIOS — auto power-on after a power cut (do this first).**
Enter BIOS/UEFI (Del/F2/F10 at boot) and set:

- **"Restore on AC Power Loss" / "After Power Failure" / "AC Recovery"** → **Power On**

This is the setting that makes the mini turn itself back on when building power returns — no button press.

**2. Auto-login.** Run `netplwiz`, uncheck "Users must enter a user name and password", enter the kiosk account's credentials. (Or use Sysinternals Autologon.)

**3. Auto-start the kiosk browser with auto-recovery.**
Save this as `signage-kiosk.bat` and put it in the Startup folder
(`shell:startup` → `C:\Users\<user>\AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Startup`):

```bat
@echo off
:loop
start /wait "" "C:\Program Files\Google\Chrome\Application\chrome.exe" ^
  --kiosk --incognito --noerrdialogs --disable-session-crashed-bubble ^
  --disable-infobars --check-for-update-interval=604800 ^
  "http://10.25.182.71:8080/screen?site=078"
timeout /t 3 /nobreak >nul
goto loop
```

The `:loop` relaunches Chrome if it ever closes = auto-recovery. (Edge works too: use `msedge.exe` with the same flags.)

**4. Never sleep / never blank the display:**

```powershell
powercfg /change standby-timeout-ac 0
powercfg /change monitor-timeout-ac 0
```

Also disable the screensaver (Settings → Lock screen → Screen saver → None), and at scale push all of the above via GPO / Intune.

---

## Raspberry Pi (Pi 4 / Pi 5)

The Pi has **no power button**, so it already boots the moment power returns — the wall-mount power-cut case is handled for free.

**1. OS:** flash **Raspberry Pi OS** with the Raspberry Pi Imager. In the imager's advanced settings, set the hostname, enable SSH, and set a user, so you never need a keyboard on the wall.

**2. Autostart Chromium in kiosk mode.** Create `/home/pi/kiosk.sh`:

```bash
#!/bin/bash
export DISPLAY=:0
xset s off; xset -dpms; xset s noblank     # no screensaver / no blanking
unclutter -idle 0 &                         # hide the mouse cursor
while true; do
  chromium-browser --kiosk --incognito --noerrdialogs \
    --disable-session-crashed-bubble --disable-infobars \
    "http://10.25.182.71:8080/screen?site=078"
  sleep 3
done
```

```bash
chmod +x /home/pi/kiosk.sh
sudo apt-get install -y unclutter
```

**3. Launch it on login** — add to `~/.config/lxsession/LXDE-pi/autostart`:

```
@/home/pi/kiosk.sh
```

Enable desktop auto-login via `sudo raspi-config` → System Options → Boot / Auto Login → Desktop Autologin.

> For maximum reliability on 24/7 screens, boot from a **USB SSD** instead of a microSD card, and use the **official power supply**.

---

## Amazon Fire TV Stick

Fire OS is locked down — you can't run `chrome --kiosk`. Use a kiosk-browser app:

1. Enable developer options, install a **kiosk browser app** (e.g. "Fully Kiosk Browser" or similar) from the Appstore or via sideload.
2. Set its start URL to `http://10.25.182.71:8080/screen?site=078` (use the site code for that TV's location) and enable its kiosk / auto-start / screen-always-on options.
3. The Fire Stick is USB-powered, so it **boots automatically when power returns** — the power-cut case is handled, though kiosk lockdown is fiddlier than on a mini PC or Pi.

---

## Testing the power-cut recovery (before anything goes on a wall)

1. Get a player looping `/screen` on a desk monitor.
2. Pull its power, wait, plug it back in.
3. It should: power on by itself → auto-login → launch the browser → resume the loop, hands-free.

If it does that on the desk, it'll do it on the wall.
