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
on `localhost` only, unless you turn on LAN access (see below).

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

## Launcher settings

| Setting | What it does |
|---|---|
| App port | Default 3000. If the port is busy, the launcher uses the next free port for that run. |
| Mode | **Production** (fast, built once) or **Development** (hot reload, for working on the code). |
| Allow other devices on my network | Listens on all interfaces so phones and tablets can connect. Use it only on a trusted network. Cookies are sent over plain HTTP. |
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
| Can't sign in from another device | Turn on **Allow other devices on my network**, restart, and open `http://<your-PC-IP>:3000`. |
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
