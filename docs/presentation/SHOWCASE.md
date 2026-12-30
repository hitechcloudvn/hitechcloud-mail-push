<p align="center"><img src="images/banner-en.png" alt="HiTechCloud Mail push"></p>

# HiTechCloud Mail push: showcase

**English** · [Tiếng Việt](SHOWCASE.vi.md) · [Back to README](../../README.md)

Relay that wakes the phone when a mailbox changes, without seeing the mail.

Download: [PowerPoint](hitechcloud-mail-push-en.pptx) · [PDF](hitechcloud-mail-push-en.pdf)

## Push without giving up privacy

| Before | With this project |
| --- | --- |
| Instant mail needs a server that reads your inbox | The relay gets an id, never subject, sender or body |
| Notification services keep your sign-in | The access token is used once to prove ownership, then dropped |
| Addresses pile up in a database | Only an HMAC of the address is stored, with an expiry time |

## What the relay does

<img src="images/features-en.png" alt="Two sources; Two targets; Checked callers; Bursts merged; Limits; Quiet logs">

## From change to notification

<img src="images/flow-en.png" alt="Provider → Relay → APNs or FCM → Phone">

## In the repository

| Part | What it does |
| --- | --- |
| api/, src/routes/ | One function per route and its handler |
| src/store.ts | Everything kept in Redis, all with a time limit |
| src/apns.ts, src/fcm.ts | Senders for Apple and Google |
| src/proofs.ts | Checks that the app owns the account |
| selfhost/ | Node server, Docker Compose and a systemd unit |
| docs/REFERENCE.md | API, payloads, variables and cloud set-up |

## Run your own relay

1. Create the APNs key and, for Android, the Firebase account
2. Set up the Pub/Sub topic and its push subscription
3. Fill in .env from .env.example
4. Deploy on Vercel or with selfhost/, then check /healthz

```bash
pnpm install --frozen-lockfile
pnpm typecheck && pnpm test     # runs offline
pnpm build

# plain Node 24 server behind a TLS proxy
PORT=8080 HOST=127.0.0.1 pnpm start

# or Docker, Redis included
cp .env.example .env
SRH_TOKEN=$(openssl rand -hex 32) \
  docker compose -f selfhost/docker-compose.yml up -d
```

## What to expect

- **No public relay.** Nothing answers at push-mail.hitechcloud.vn yet
- **IMAP is not covered.** IMAP accounts have no signal to forward, apps poll them
- **AGPL duty.** If you run a modified relay for others, offer them its source
- **Cloud accounts needed.** Apple, Google Cloud and Firebase set-up is on your side

## Deck preview

[<img src="images/deck-en.png" alt="Deck preview">](hitechcloud-mail-push-en.pdf)
