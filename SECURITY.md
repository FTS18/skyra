# Security Policy

## Supported Versions

Skyra publishes fixes on the `main` branch and in the latest tagged GitHub Release.

| Version | Supported |
| :--- | :--- |
| Latest (`main` / latest tag) | Yes |
| Older snapshots | No |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities (XSS, injection, unsafe origin proxies, Capacitor intent/WebView exposure, or leaked build credentials).

Instead, report vulnerabilities privately through GitHub Security Advisories:

- Open a private draft advisory at [github.com/FTS18/skyra/security/advisories/new](https://github.com/FTS18/skyra/security/advisories/new)

Include:
1. Affected package or route (`apps/web`, `apps/api`, `apps/mobile`, or `packages/*`).
2. Minimal steps or proof-of-concept to reproduce.
3. Expected vs. observed behavior and potential impact.

## Security Design Notes

- **`apps/api` External Proxy Routes:** TLE, MPC comet, and Wikipedia summary lookups validate inputs and enforce request timeouts without exposing internal secrets or server-side tokens.
- **Skyra Gallery, Vault & Media Privacy:** Public submissions require explicit opt-in consent, short-lived HMAC-SHA256 `publishTicket` anti-replay verification (`SKYRA_PUBLISH_SECRET`), client-side EXIF/XMP/ICCP stripping, and server-side clean-WebP validation (`webpGuard.ts`). Private and unlisted plates are stored in an isolated `skyra-gallery-private` R2 bucket behind Firebase RS256 ID token verification (`firebaseJwt.ts`) or share tokens; public plates move out of `skyra-gallery-public` automatically on visibility change or 3-report auto-hide. Rate-limit, report, and like keys store hashed identifiers rather than raw client IPs.
- **Moderation & Cloud Rollout Auth:** Moderation queue endpoints require `X-Moderator-Key` (`GALLERY_MODERATOR_KEY`) checked with constant-time equality. Azure Container Apps CI rollouts use passwordless GitHub OIDC federation scoped strictly to `skyra-rg` rather than long-lived credentials.
- **Physical Mount Bridge (`Alpaca` / `WebSerial`):** Telescope mount endpoints default to explicit local user configuration (`http://127.0.0.1:11111` or browser-prompted serial ports) with no hardcoded credentials.
- **Release Signing Keys:** Android release keystore secrets (`ANDROID_KEYSTORE_*`) and Cloudflare deploy tokens (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) live exclusively in GitHub Actions Secrets and never enter version control.
