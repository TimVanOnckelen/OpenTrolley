---
title: Account, recovery and devices
description: Sign in, link SSO, recover a forgotten password and manage sessions.
---

# Account, recovery and devices

## Signing in

- **Local account:** email address and password.
- **Single sign-on (OIDC):** if your administrator enabled it, a button appears on the sign-in screen. An SSO identity is linked to an existing account only after you confirm
  while signed in; matching email addresses alone never link accounts.
- Administrators may switch off password sign-in and require SSO.

## Forgot your password?

There is no "email me a reset link", because the server has no email. Instead:

1. Ask an owner or admin of your household.
2. They create a **single-use recovery link** for your account in the admin area and send it to you.
3. Open the link and choose a new password. The link expires and stops working after one use.

Restoring a server from a JSON backup also requires recovery links, because backups never contain passwords.

## Sessions and devices

In your account settings you can see every web session and mobile device signed in as you, with last activity, and **revoke** any of them. Revoking a device signs it out and removes
its push registrations. Do this immediately for a lost phone. Owners and admins can revoke sessions of other members (for example a compromised or disabled account).

Web sessions expire after an idle period (14 days by default) and after a maximum lifetime (30 days). Mobile apps keep a short-lived access token and a longer refresh token in the
system keychain or keystore.

## Changing your password

Changing your password signs out your other sessions.
