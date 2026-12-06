# Security policy

## Supported versions

OpenTrolley is pre-1.0. Only the latest released version (and the `main` branch) receives security fixes; there are no maintained release branches. Production installs should pin a released version (`OPENTROLLEY_VERSION`) and upgrade promptly.

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub's [private vulnerability reporting](https://github.com/TimVanOnckelen/OpenTrolley/security/advisories/new) instead of opening a public issue. Include:

- A description of the vulnerability and its impact
- Steps to reproduce
- A suggested mitigation or fix, if you have one

We acknowledge reports as soon as possible and work with you on a coordinated fix and disclosure.

Threat model, controls and the self-hoster hardening checklist: [Security and privacy](https://timvanonckelen.github.io/OpenTrolley/admin/security).

## Security practices for operators

- Run OpenTrolley behind a TLS reverse proxy and set `PUBLIC_URL` and `TRUST_PROXY` correctly ([deployment guide](https://timvanonckelen.github.io/OpenTrolley/admin/deployment)).
- Keep `SESSION_SECRET`, the database password and backup passphrases private; never commit them.
- Pin a stable image version instead of `latest` and keep the host, Docker and PostgreSQL up to date.
- Take and test backups before upgrading ([operations guide](https://timvanonckelen.github.io/OpenTrolley/admin/operations)).
