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
- **Physical Mount Bridge (`Alpaca` / `WebSerial`):** Telescope mount endpoints default to explicit local user configuration (`http://127.0.0.1:11111` or browser-prompted serial ports) with no hardcoded credentials.
- **Release Signing Keys:** Android release keystore secrets (`ANDROID_KEYSTORE_*`) live exclusively in GitHub Actions Secrets and are decoded transiently in CI without entering version control.
