<p align="center"><img src="docs/presentation/images/banner-en.png" alt="HiTechCloud Mail push: Relay that wakes the phone when a mailbox changes, without seeing the mail"></p>

# HiTechCloud Mail push

**English** · [Tiếng Việt](README.vi.md)

Gmail and Outlook can say that a mailbox changed, but they cannot reach an app on a phone. This TypeScript service receives those signals and wakes the right iPhone or Android phone, which then fetches the mail itself. **It is not running yet:** the HiTechCloud Mail apps check for mail in the background until a relay is deployed.

**Showcase**: [features, flow, components](docs/presentation/SHOWCASE.md) · **Overview deck**: [PowerPoint](docs/presentation/hitechcloud-mail-push-en.pptx), [PDF](docs/presentation/hitechcloud-mail-push-en.pdf)

**Full set in Vietnamese**: [guides](docs/vi/README.md) · [deck](docs/presentation/hitechcloud-mail-push-day-du-vi.pdf) · [catalog](docs/presentation/hitechcloud-mail-push-catalog-vi.pdf) · [handbook](docs/presentation/hitechcloud-mail-push-so-tay-ky-thuat-vi.pdf)

<p align="center"><img src="docs/presentation/images/features-en.png" alt="What the relay does: Two sources; Two targets; Checked callers; Bursts merged; Limits; Quiet logs"></p>

## How it works

<p align="center"><img src="docs/presentation/images/flow-en.png" alt="Provider → Relay → APNs or FCM → Phone"></p>

## Origin

<!-- hitechcloud:keep -->
> **HiTechCloud Mail** is a modified version of [Nimbra push](https://github.com/nimbra-mail/push) by Luan Gjokaj and the Nimbra contributors, rebranded by [HiTechCloud](https://hitechcloud.vn). It keeps upstream's license (AGPL-3.0-or-later, [LICENSE](LICENSE)) and full history; what changed is in [CHANGES-HITECHCLOUD.md](CHANGES-HITECHCLOUD.md) and [NOTICE](NOTICE).
<!-- /hitechcloud:keep -->

## What the relay knows

- **No mail.** Gmail's notification has an address and a history id, Graph's a subscription id and a message id. The device fetches the mail over its own connection.
- **No OAuth tokens kept.** The app sends an access token once at registration, to prove that it owns the account. It is never stored or logged.
- **No addresses kept.** A Gmail address is stored as an HMAC. Pushes carry an opaque hint, and the server refuses a hint that contains `@`.
- **Everything expires.** All records in Redis have a time limit.
- **Logs** have a fixed set of fields without addresses, tokens or ids.

IMAP accounts have no push to listen to. The apps check them in the background.

## Endpoints

| Endpoint | Purpose |
| --- | --- |
| `POST`, `DELETE /v1/devices` | Register, update or forget a device |
| `POST`, `DELETE /v1/accounts` | Register a Gmail address or a Graph subscription for a device |
| `POST /v1/gmail` | Receives Pub/Sub pushes, authenticated with OIDC |
| `POST /v1/graph`, `/v1/graph/lifecycle` | Receives Microsoft Graph notifications |
| `GET /healthz` | Answers 204 on a self-hosted relay |

Request bodies, replies, push payloads, coalescing and limits are in [docs/REFERENCE.md](docs/REFERENCE.md#api-v1).

## Environment

| Variables | For |
| --- | --- |
| `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_TOPIC`, `APNS_PRIVATE_KEY` | Apple push |
| `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY` | Android push, all three or none |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Upstash Redis |
| `ADDRESS_HMAC_KEY` | At least 32 random characters |
| `GOOGLE_CLIENT_IDS`, `PUBSUB_AUDIENCE`, `PUBSUB_SERVICE_ACCOUNT` | Gmail registration and Pub/Sub |
| `PUBLIC_BASE_URL` | Public origin of the relay, without a trailing slash |

Never commit the private keys. [docs/REFERENCE.md](docs/REFERENCE.md#environment) explains each variable.

## Development

```bash
pnpm install
pnpm typecheck
pnpm test
```

The tests run offline with an in-memory store and fake senders.

## Deployment

- **Vercel:** a project from this repository with the Upstash Redis integration. See [Deploy](docs/REFERENCE.md#deploy).
- **Your own server:** `pnpm build`, then `PORT=8080 HOST=127.0.0.1 pnpm start` behind a TLS reverse proxy, or Docker with `selfhost/Dockerfile` and an Upstash store. The Docker Compose sample does not work with plain Redis yet. See [Self-hosting](docs/REFERENCE.md#self-hosting-hitechcloud).
- **Cloud accounts:** [Pub/Sub](docs/REFERENCE.md#google-cloud-pubsub-setup) and [Firebase](docs/REFERENCE.md#firebase-android-setup) commands.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) describes the workflow. Report security problems privately, see [SECURITY.md](SECURITY.md). Questions go to [HiTechCloud Support](https://support.hitechcloud.vn).

## License

GNU Affero General Public License v3.0 or later ([LICENSE](LICENSE)). Versions released before this change were MIT ([docs/license-history/MIT-LICENSE.txt](docs/license-history/MIT-LICENSE.txt)). If you run a modified relay as a network service, offer its source to the people who use it, under the same license.

## Project documents

[License](LICENSE) · [Notices](NOTICE) · [Security policy](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Support](SUPPORT.md) · [Changelog](CHANGELOG.md)
