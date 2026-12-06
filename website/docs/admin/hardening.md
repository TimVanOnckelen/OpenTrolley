---
title: Security hardening checklist
description: A practical checklist for running OpenTrolley safely on the internet.
---

# Security hardening checklist

OpenTrolley is designed to be safe by default, but the server is yours to protect. The project's security model, supported versions and how to report a vulnerability are in
[`SECURITY.md`](https://github.com/TimVanOnckelen/OpenTrolley/blob/main/SECURITY.md). A deeper threat model and review notes are kept in
[`docs/security.md`](https://github.com/TimVanOnckelen/OpenTrolley/blob/main/docs/security.md) in the repository.

## Before you expose it

- [ ] Complete the one-time setup yourself before opening ports ([installation](./installation.md#4-one-time-setup)).
- [ ] Serve only over **HTTPS** and set `PUBLIC_URL` to the `https://` address so cookies are `Secure`/`__Host-` prefixed.
- [ ] Put a reverse proxy in front; do **not** publish the app port (`OPENTROLLEY_BIND=127.0.0.1`, or use the Caddy/tunnel overlays).
- [ ] Set `TRUST_PROXY` to the exact number of proxies, or their addresses. Never `true` while the app port is reachable from the internet.
- [ ] Pin `OPENTROLLEY_VERSION` to a release; subscribe to releases and upgrade promptly.
- [ ] Use a random `POSTGRES_PASSWORD` (`generate-env.sh`), keep `.env` mode 600, and never publish the database port.

## Accounts

- [ ] Use strong, unique passwords or OIDC with MFA at the provider; disable password sign-in (`LOCAL_LOGIN_ENABLED=false`) if all members can use SSO.
- [ ] Give people the lowest role they need (viewer or editor); keep few owners and admins.
- [ ] Use short expiries and single-use [invitations](../user/household-and-roles.md); revoke unused ones.
- [ ] Review members and sessions periodically; revoke lost devices at once.
- [ ] Keep the defaults of the login rate limit (`LOGIN_RATE_LIMIT_*`); lower them rather than raise them.

## Data protection

- [ ] There is **no end-to-end encryption**: protect the host, the database volume and every backup (disk encryption, restricted permissions).
- [ ] Use encrypted JSON backups (`BACKUP_PASSPHRASE`) when copying them off the machine, and restrict who can read `pg_dump` files.
- [ ] Keep `/admin`, `/metrics` and health endpoints away from the public internet where practical: `METRICS_TOKEN`, firewall or proxy rules.
- [ ] Leave `LOG_CLIENT_IP=false` unless you need it; logs never contain secrets, tokens or cookies.
- [ ] Do a restore drill at least once ([Operations](./operations.md#restore)).

## Push and external services

- [ ] Understand that mobile push goes through Expo, Apple and Google ([Notifications and push](./notifications.md)). Disable it (`NOTIFICATIONS_ENABLED=false`) if that is unacceptable.
- [ ] Keep `PUSH_ENDPOINT_ALLOWLIST` at its default unless you know why you need other push hosts; it prevents the server from being used to call arbitrary URLs.
- [ ] Keep VAPID and OIDC secrets in `.env` or the admin UI only; they are never returned by the API.

## Host

- [ ] Keep the OS, Docker and the proxy patched; enable a firewall that allows only 80/443 (and SSH from trusted addresses).
- [ ] The container runs without published database ports and does not need access to the Docker socket. Do not mount it.
- [ ] Monitor `/readyz`, disk space and the [suggested alerts](./operations.md#monitoring).
