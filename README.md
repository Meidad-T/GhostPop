<p align="center"><img src="docs/ghost.png" width="96" alt="GhostPop"></p>

<h1 align="center">GhostPop</h1>
<p align="center"><b>Reminders that pop up on top of everything, at the exact time you choose.</b></p>

---

## Install it (Windows 10 or 11)

1. Get this folder onto your Windows PC, either way works:
   - `git clone https://github.com/Meidad-T/GhostPop.git`, or
   - on GitHub click the green **Code** button → **Download ZIP**, then right-click the ZIP → **Extract All**.
2. Open the folder and **double-click `GhostPop-Setup.exe`**.
3. Click **Install**. GhostPop opens by itself when it's done.

No admin password and no extra downloads needed. You'll get a GhostPop shortcut on your desktop and in the Start menu.

> **"Windows protected your PC"?** Click **More info → Run anyway**. Windows shows this for any app
> that isn't signed with a paid certificate. It mostly appears if you downloaded the ZIP instead of cloning.

## How to use it

| | |
|---|---|
| **My Week** | Your regular weekly schedule (Sunday to Saturday). **Click any empty spot** to add a reminder at that time. It repeats every week. |
| **Calendar** | Any date in 2026, 2027, 2028 and beyond. Click a day to see its reminders, or the **+** on a day to add one. |
| **Templates** | Saved looks and messages (e.g. orange "Time to wrap up!"). Click one to reuse it on a new reminder. |
| **New reminder** | The big purple button. Type a message, pick a time and how often: *just once*, *every day*, *every week* (pick the days), or *every month*. |

When you add a reminder you can also pick its **background color, text color and text size**. The preview shows
exactly what it will look like, and **Show me a test pop-up** shows a real pop-up right away. Like the look? Click **Save this look as a template**.

### The pop-up

- Appears at the **exact minute**, **on top of every other window**, on **every screen** you have.
- It stays until you click **OK, got it**. Keyboard presses and Alt+F4 won't close it by accident.
- If nobody clicks, it closes itself after **1 hour** (you can change this in ⚙ Settings).
- Plays a soft chime (can be turned off in ⚙ Settings).

### It works even when GhostPop is closed

Closing the GhostPop window does **not** stop your reminders. GhostPop starts by itself when Windows starts
and waits quietly next to the clock (look for the little ghost in the system tray; click it to open GhostPop).
The only way to stop a reminder is to open it in GhostPop and click **Delete**.

If the computer is asleep or off at reminder time, the pop-up can't appear. If it wakes up within 10 minutes of
the time, the reminder still pops up.

## Uninstall

Windows **Settings → Apps → Installed apps → GhostPop → Uninstall**. Your reminders stay saved in
`%APPDATA%\GhostPop`, so they come back if you reinstall.

---

## For developers

| Path | What it is |
|---|---|
| `GhostPop-Setup.exe` | The installer (built on Windows by GitHub Actions) |
| `src/GhostPop/` | The app: C# on .NET Framework 4.7.2 (built into Windows), WinForms + WebView2. Tray agent, scheduler, pop-up windows |
| `src/GhostPop/ui/` | The interface (HTML/CSS/JS), embedded in the exe. Open `index.html` in a browser to work on it with demo storage |
| `src/installer/` | Inno Setup script (per-user install, Start menu/desktop shortcuts, start with Windows) |
| `.github/workflows/build-windows.yml` | Builds on Windows, installs the app, runs `GhostPop.exe --selftest` (screenshots + an on-time check of a real scheduled reminder) and publishes the results to the `ci-output` branch |

Command line: `GhostPop.exe` opens the window (or brings the running one to the front), `--background` starts quietly in the tray, `--quit` stops it.
Data lives in `%APPDATA%\GhostPop\data.json`; the log is in `%LOCALAPPDATA%\GhostPop\log.txt`.
