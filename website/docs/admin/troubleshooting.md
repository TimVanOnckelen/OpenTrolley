---
title: Troubleshooting
description: Common failures and how to fix them.
---

# Troubleshooting

| Symptom                                                    | Cause / fix                                                                                               |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Container restarts, log says "Refusing to start ... newer" | Downgrade guard, see above                                                                                |
| Log "The database is not reachable after N attempts"       | Wrong `DATABASE_URL`/password or db unhealthy; `docker compose logs db`                                   |
| `/readyz` 503                                              | Database down; app recovers automatically                                                                 |
| Clients keep getting `410 resync_required`                 | Expected once after a restore or after being offline longer than tombstone retention                      |
| `ot_job_last_success_timestamp_seconds` stale              | Job failing: Admin Status shows the failed run, `docker compose logs app \| grep '"job"'`                 |
| Push not delivered                                         | `ot_push_provider_results_total{result="rejected"}`: check VAPID/Expo credentials; `gone` is normal churn |
| Restore says "not a fresh server"                          | Restore needs an empty installation; create a new one (`down --volumes` on a scratch stack)               |

## Other things to check

- **Cannot sign in from the PWA over HTTP:** secure cookies need HTTPS. Set `PUBLIC_URL` to the `https://` address and use a [reverse proxy](./reverse-proxy.md).
- **Every user appears with the proxy's IP or rate limits trigger for everyone:** set `TRUST_PROXY` to the number of proxy hops ([trusted proxies](./reverse-proxy.md#trusted-proxies)).
- **Realtime updates do not arrive but pulling works:** the proxy blocks WebSocket upgrades, or `PUBLIC_URL` / `WS_ALLOWED_ORIGINS` do not match the origin users open.
- **No push notifications:** see [Notifications and push](./notifications.md#troubleshooting).
- **Locked-out owner:** another owner or admin creates a single-use recovery link. If nobody can sign in, restore from backup onto a fresh server and use the restore CLI's temporary owner password ([Operations](./operations.md#restore)).
- **No email arrives:** by design the server sends none; invitations and recovery links are shared by hand.

Report bugs at the [issue tracker](https://github.com/TimVanOnckelen/OpenTrolley/issues). Never post logs unredacted if you enabled `LOG_CLIENT_IP`.
