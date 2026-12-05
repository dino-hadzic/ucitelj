# Setting up Učitelj on Linux

Tested on Ubuntu. It should work on any x64 or ARM64 distribution with glibc (Debian, Fedora, Arch, Mint, …) and
on WSL2. You don't need root, Docker or a separate database install for the default setup. `start.sh` also works
on macOS.

## 1. Get the code

```bash
git clone https://github.com/dino-hadzic/ucitelj.git
cd ucitelj
```

`start.sh` only needs `bash` plus `curl` or `wget` and `tar`. Most systems already have them. If not:
`sudo apt install curl tar xz-utils` (Debian/Ubuntu) or `sudo dnf install curl tar xz` (Fedora).

## 2. Start it

```bash
./start.sh
```

1. If Node.js 20.10 or newer isn't on your `PATH`, the script downloads a private copy into `.ucitelj/node`. The
   download comes from nodejs.org and is checked against its published SHA-256 checksum. Nothing is installed
   system-wide.
2. Your browser opens the **launcher** at <http://127.0.0.1:3999>. On a server with no desktop, open that address
   yourself; see [Headless servers](#headless-servers-ssh).
3. Pick a database:
   * **Portable PostgreSQL** (recommended): a private PostgreSQL 16 stored in `.ucitelj/pgdata`. It starts and
     stops with the launcher. It can't run as root, so run `start.sh` as a normal user.
   * **Docker**: uses `docker-compose.yml` (PostgreSQL on port 5433). Your user needs Docker access
     (`sudo usermod -aG docker $USER`, then log out and back in).
     The launcher stops the container on Quit only if it started it.
   * **Existing PostgreSQL**: paste a `postgresql://user:password@host:5432/dbname` URL.
4. Click **Install & start**. The first run installs packages, creates `.env` with a new encryption key, prepares
   the database, builds the app and starts it. It takes about 2–5 minutes. Later starts take a few seconds.
5. When it finishes, Učitelj opens at <http://localhost:3000>.

**Keep the terminal open while you use the app.** **Ctrl+C**, closing the terminal, or clicking
**Quit (stop everything)** stops the app and the database.

To skip the setup screen (for example in scripts): `./start.sh --auto`. To not open a browser: `./start.sh --no-browser`.
To use another launcher port: `./start.sh --launcher-port 4000`.

## 3. First steps in the app

1. **Register** an account. It is stored only in your local database.
2. Open **Settings → AI configuration → Add AI provider**. Pick a provider and paste an API key, or point it at a
   local server (Ollama at `http://localhost:11434`, LM Studio at `http://localhost:1234`). Then click
   **List models** and **Test**. The launcher shows a notice when it detects Ollama or LM Studio running.
3. Go to the dialogue and type *“Teach me …”*.

## Daily use

* Run `./start.sh`. With **Start automatically** on, it starts everything and opens the app.
* **Create desktop shortcut** in the launcher adds a `ucitelj.desktop` entry to your application menu and desktop.
* If the launcher is already running, `./start.sh` just opens it again.

## Launcher settings

| Setting | What it does |
|---|---|
| App port | Default 3000. If the port is busy, the launcher uses the next free port for that run. |
| Mode | **Production** (fast, built once) or **Development** (hot reload, for working on the code). |
| Allow other devices on my network | Listens on all interfaces so phones and tablets can connect. Use it only on a trusted network. Cookies are sent over plain HTTP. |
| Start automatically | Skips the setup screen on later runs and starts straight away. |

**Tools**: **Rebuild**, **Reinstall packages**, and **Update from git** (`git pull --ff-only`, then reinstall,
migrate and rebuild only what changed).

## Headless servers (SSH)

The launcher and app listen on `127.0.0.1`. From your own computer, forward both ports:

```bash
ssh -L 3999:127.0.0.1:3999 -L 3000:127.0.0.1:3000 you@server
cd ucitelj && ./start.sh --no-browser
```

Then open <http://127.0.0.1:3999> locally. To keep it running after you log out, use `tmux`/`screen`, or set it up
properly with [DEPLOYMENT.md](DEPLOYMENT.md). For a public, HTTPS deployment, use DEPLOYMENT.md rather than the
launcher.

## Your data and keys

* `.env` holds `APP_ENCRYPTION_KEY`. It encrypts the AI provider keys you save. **Back up `.env`.** If you lose it,
  you have to enter your provider keys again.
* `.ucitelj/pgdata` holds the portable database. Back it up with the launcher stopped.
* To start over completely, quit the launcher and run `rm -rf .ucitelj .env`.

## Troubleshooting

| Problem | Fix |
|---|---|
| `Permission denied` running `./start.sh` | `chmod +x start.sh`, or run `bash start.sh`. |
| “cannot run as root” | Run as a normal user, or choose Docker or an existing PostgreSQL. |
| Node.js download fails (proxy or offline) | Install Node.js 20.10+ with your package manager or [nvm](https://github.com/nvm-sh/nvm), then run again. |
| Portable PostgreSQL fails on Alpine/musl | Its binaries need glibc. Use Docker or an existing PostgreSQL. |
| Docker: “permission denied” | `sudo usermod -aG docker $USER`, then log out and back in. |
| “Port 5433 is already used” | Another PostgreSQL is using that port. Stop it, or use **Portable PostgreSQL**. |
| Browser doesn't open | Open <http://127.0.0.1:3999> yourself. |
| Anything else | `.ucitelj/launcher.log`, or the **Log** panel in the launcher. |

## Manual setup (without the launcher)

```bash
npm ci
cp .env.example .env
# Generate a key and paste it into APP_ENCRYPTION_KEY in .env:
openssl rand -base64 32
docker compose up -d            # PostgreSQL 16 on localhost:5433
npx prisma migrate deploy
npm run dev                     # http://localhost:3000
```
