# Changes by HiTechCloud

This repository is a modified version of **Nimbra push**, the push relay of the Nimbra email client:

| | |
| --- | --- |
| Original work | https://github.com/nimbra-mail/push |
| Based on | commit `dbb37b7d335ce81f1f8cef15d51b478132d1e933` (2026-12-23) |
| Original authors | Luan Gjokaj and the Nimbra contributors (the full git history is kept here) |
| License | AGPL-3.0-or-later (LICENSE), unchanged; HiTechCloud's changes are under the same license |
| Modified by | Pho Tue Software Solutions JSC (HiTechCloud), https://hitechcloud.vn |

## 2026-12-27: 0.1.0-hitechcloud.1

1. Rebranded as HiTechCloud Mail push: package `hitechcloud-mail-push`, the device header `X-HiTechCloud-Mail-Device`, the APNs topic `vn.hitechcloud.mail`, the alert title "HiTechCloud Mail", the public origin `https://push-mail.hitechcloud.vn` (the address the HiTechCloud Mail apps and engine use). Links point to https://hitechcloud.vn and https://support.hitechcloud.vn; icons are HiTechCloud's logo.
2. Self-hosting next to Vercel (selfhost/): a Node HTTP server with the same routes and headers as vercel.json (`pnpm build && pnpm start`), a Dockerfile, a docker-compose file with Redis behind an Upstash-compatible REST proxy, and a sample systemd unit.
3. CI builds the self-hosted server too; tagged releases attach the built server.
4. Added NOTICE, this file and tools/rebrand/.

**Not deployed.** Nothing runs at `push-mail.hitechcloud.vn` yet (no DNS record). Running it needs: an APNs key (Apple Developer account: Team ID, Key ID, the .p8 key, bundle id `vn.hitechcloud.mail`), a Google Cloud project with a Pub/Sub topic and an invoker service account (Gmail watch), the OAuth client ids the apps sign in with (`GOOGLE_CLIENT_IDS`), optionally Firebase (FCM) for Android, Redis, and `ADDRESS_HMAC_KEY`. See README.md › Deploy and selfhost/.

## 2027-01-02: merged upstream

1. Merged nimbra-mail/push up to commit `47b82d2` (2026-12-30): a newer version of the action that checks pull request titles. The relay itself has no change.

## Keeping up with upstream

```sh
git fetch upstream
git merge upstream/main
python3 tools/rebrand/rebrand.py push            # then pnpm typecheck && pnpm test
python3 tools/rebrand/rebrand.py push --check    # nothing left to rename
```
