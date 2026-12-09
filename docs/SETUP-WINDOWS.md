# Setting up Učitelj on Windows

This guide covers Windows 10 and 11 (x64 or ARM64). You don't need admin rights, Docker or a separate database
install for the default setup.

## 1. Get the code

Pick one:

* **With Git**: install [Git for Windows](https://git-scm.com/download/win), then in PowerShell:
  ```powershell
  git clone https://github.com/dino-hadzic/ucitelj.git
  ```
* **Without Git**: on GitHub, click **Code → Download ZIP**, then right-click the ZIP and choose **Extract All**.
  (Use **Update from git** in the launcher only with a Git clone. To update a ZIP copy, download the new ZIP.)

Put the folder somewhere you can write to, such as `C:\Users\<you>\ucitelj`. Avoid `C:\Program Files` and folders
synced by OneDrive: syncing the local database files can corrupt them.

## 2. Start it

Double-click **`start.bat`** in the folder.

1. A console window opens. If Node.js 20.10 or newer isn't installed, it asks whether to download a private copy
   (about 30 MB) into `.ucitelj\node`. Press **Y**. The download comes from nodejs.org and is checked against its
   published SHA-256 checksum. Nothing is installed system-wide.
2. Your browser opens the **launcher** at <http://127.0.0.1:3999>.
3. Pick a database:
   * **Portable PostgreSQL** (recommended): a private PostgreSQL 16 stored in `.ucitelj\pgdata`. It starts and
     stops with the launcher.
   * **Docker**: uses `docker-compose.yml` (PostgreSQL on port 5433). Needs Docker Desktop to be running. The
     launcher stops the container on Quit only if it started it.
   * **Existing PostgreSQL**: paste a `postgresql://user:password@host:5432/dbname` URL.
4. Click **Install & start**. The first run installs packages, creates `.env` with a new encryption key, prepares
   the database, builds the app and starts it. It takes about 2–5 minutes. Later starts take a few seconds.
5. When it finishes, Učitelj opens at <http://localhost:3000>.

**Keep the console window open while you use the app.** Closing it, pressing **Ctrl+C**, or clicking
**Quit (stop everything)** in the launcher stops the app and the database.

If Windows Defender Firewall asks about `node.exe` or `postgres.exe`, you can click **Cancel**. Everything listens
on `localhost` only, unless you turn on phone access (see [Use it on your phone](#use-it-on-your-phone)).

## 3. First steps in the app

1. **Register** an account. It is stored only in your local database.
2. Open **Settings → AI configuration → Add AI provider**. Pick a provider and paste an API key, or point it at a
   local server (Ollama at `http://localhost:11434`, LM Studio at `http://localhost:1234`). Then click
   **List models** and **Test**. The launcher shows a notice when it detects Ollama or LM Studio running.
3. Go to the dialogue and type *“Teach me …”*.

## Daily use

* Double-click `start.bat` (or the desktop shortcut). It starts everything automatically and opens the app.
* **Create desktop shortcut** in the launcher adds an `Ucitelj` shortcut to your desktop.
* If the launcher is already running, `start.bat` just opens it again.

## Use it on your phone

Učitelj still runs on this computer; the phone opens it in Chrome and can install it as an app with its own
icon. It works on older phones too (tested on a Redmi Note 8 Pro–sized screen). Chrome must be version 111 or
newer: update it from the Play Store. Mi Browser and other built-in browsers can't install it.

There are two ways to connect. You can turn on both in the launcher's **Phone and tablet** settings.

**On your home Wi-Fi**

1. Tick **On my home Wi-Fi** and press **Start** (or **Restart**). The launcher shows a QR code.
2. Scan it with the phone's camera. A setup page opens in Chrome.
3. Tap **Download certificate**, then install it: **Settings → search “certificate” → Install a certificate →
   CA certificate → Install anyway** and pick `ucitelj-ca.crt`. Android needs a screen lock for this. You do this
   once per phone.
4. Tap **Open Učitelj**, sign in, then Chrome **⋮ → Install app** (or **Add to Home screen**).

The certificate is made on this computer (in `.ucitelj\\certs`) and can only vouch for home-network addresses, not
for real websites. When Windows Defender Firewall asks about `node.exe`, allow it on **Private networks**. Your
Wi-Fi must be set to private for that: **Settings → Network & internet → Wi-Fi → your network → Private network**.

**Anywhere, with Tailscale** (also on mobile data)

1. Install Tailscale from <https://tailscale.com/download/windows> and sign in from its tray icon.
2. Install **Tailscale** on the phone from the Play Store and sign in with the same account.
3. Tick **Anywhere, with Tailscale** in the launcher and press **Restart**. The first time, the launcher may show a
   link to enable HTTPS for your tailnet: open it, click enable, then **Restart** again.
4. Scan the Tailscale QR code, sign in, and install the app from Chrome's **⋮** menu. No certificate is needed.

Only devices signed in to your Tailscale account can reach it; it is not on the public internet.

If the computer is off or the launcher is closed, the app shows a “Can't reach Učitelj” page; start the launcher
and tap **Try again**.

## Launcher settings

| Setting | What it does |
|---|---|
| App port | Default 3000. If the port is busy, the launcher uses the next free port for that run. |
| Mode | **Production** (fast, built once) or **Development** (hot reload, for working on the code). |
| On my home Wi-Fi | Phones on the same network can open the app over HTTPS on the phone port (default 3443) and install it. See [Use it on your phone](#use-it-on-your-phone). Use it only on a trusted network. The plain `http://<PC-IP>:3000` address also works, but without encryption and without app install. |
| Anywhere, with Tailscale | Shares the app with your own Tailscale devices at `https://<computer>.<tailnet>.ts.net`. |
| Phone port (Wi-Fi) | Default 3443. The QR code and certificate use it. |
| Start automatically | Skips the setup screen on later runs and starts straight away. |

**Tools**: **Rebuild** (force a fresh build), **Reinstall packages** (fixes a broken `node_modules`),
**Update from git** (`git pull`, then reinstall, migrate and rebuild only what changed).

## Your data and keys

* `.env` holds `APP_ENCRYPTION_KEY`. It encrypts the AI provider keys you save. **Back up `.env`.** If you lose it,
  you have to enter your provider keys again.
* `.ucitelj\pgdata` holds the portable database (accounts, sessions, progress). Back it up with the launcher
  stopped.
* To start over completely, quit the launcher and delete the `.ucitelj` folder and `.env`.

## Troubleshooting

| Problem | Fix |
|---|---|
| “Windows protected your PC” | Click **More info → Run anyway**. `start.bat` is a plain text file you can open in Notepad to check. |
| Window flashes and closes | Open PowerShell in the folder and run `.\start.bat` to see the message. |
| Node.js download fails (proxy or offline) | Install Node.js LTS from <https://nodejs.org> or run `winget install OpenJS.NodeJS.LTS`, then start again. |
| `npm ci` fails | Check your internet connection or proxy, then click **Reinstall packages**. Antivirus scanning `node_modules` can also cause `EPERM` errors; retrying usually helps. |
| Docker option fails | Start Docker Desktop and wait until it shows “Engine running”, or switch to **Portable PostgreSQL**. |
| “Port 5433 is already used” | Another PostgreSQL is using that port. Stop it, or use **Portable PostgreSQL**. |
| Phone: “Your connection is not private” | The certificate isn't installed on the phone yet. Open the setup address from the QR code again and repeat the install step. If you deleted `.ucitelj`, the phone needs the new certificate. |
| Phone can't open the QR address | Phone and computer must be on the same Wi-Fi (not a guest network). Check the firewall (above). The launcher lists other addresses to try. |
| Installed app stopped connecting, but the launcher runs | The computer's address on your network probably changed (the router gives out addresses). Scan the new QR code in the launcher and install the app again. To keep the address fixed, reserve it for this computer in your router's DHCP settings. The Tailscale address never changes. |
| No **Install app** in Chrome's menu | Sign in over the `https://` address, update Chrome from the Play Store, and use Chrome rather than Mi Browser. |
| Tailscale: “HTTPS (Serve) is not enabled” | Open the link the launcher shows, enable HTTPS certificates, then press **Restart**. |
| Anything else | Open `.ucitelj\launcher.log`, or look at the **Log** panel in the launcher. |

## Manual setup (without the launcher)

For developers who prefer the usual tools: install Node.js 20.10+ and Docker Desktop, then in PowerShell:

```powershell
npm ci
Copy-Item .env.example .env
# Generate a key and paste it into APP_ENCRYPTION_KEY in .env:
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
docker compose up -d          # PostgreSQL 16 on localhost:5433
npx prisma migrate deploy
npm run dev                   # http://localhost:3000
```
