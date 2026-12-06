---
title: Single sign-on (OIDC)
description: Add OpenID Connect sign-in with Authentik, Keycloak or Google.
---

# Single sign-on (OIDC)

OpenTrolley can sign users in through any standards-compliant OpenID Connect provider (authorization code flow with PKCE). Local passwords stay available unless
you turn them off.

## Rules to know first

- **An invitation is still required.** A new SSO identity can only create an account by redeeming a valid [invitation](../user/household-and-roles.md). Authenticating
  at the provider alone never creates a member.
- **No automatic linking by email.** An existing local user links an SSO identity only by signing in locally and confirming the link. This prevents account takeover by
  a provider that asserts someone else's email address.
- Disabling password sign-in (`LOCAL_LOGIN_ENABLED=false`) is possible once OIDC works. Keep one owner who can sign in through the provider, and test recovery before you lock yourself out.
- The configuration is read at startup; restart the app after changing it.

## Configuration

```ini
OIDC_ISSUER=https://id.example.com/application/o/opentrolley/
OIDC_CLIENT_ID=opentrolley
OIDC_CLIENT_SECRET=...
OIDC_BUTTON_LABEL=Sign in with Example ID   # optional
OIDC_SCOPES=openid email profile           # optional, default shown
# OIDC_REDIRECT_URI defaults to ${PUBLIC_URL}/api/v1/auth/oidc/callback
```

At the provider, register a **confidential web client** with the redirect URI `https://lists.example.com/api/v1/auth/oidc/callback` (exactly
`PUBLIC_URL` plus `/api/v1/auth/oidc/callback`). The issuer must serve `/.well-known/openid-configuration`.

## Authentik

1. Create an **OAuth2/OpenID provider**, client type _Confidential_, redirect URI as above, scopes `openid`, `email`, `profile`.
2. Create an application using this provider; copy the client ID and secret.
3. `OIDC_ISSUER` is `https://authentik.example.com/application/o/<application-slug>/` (with the trailing slash).

## Keycloak

1. In your realm create a client with _Client authentication_ on and the standard flow enabled.
2. Valid redirect URI: the callback above. Copy the secret from the _Credentials_ tab.
3. `OIDC_ISSUER` is `https://keycloak.example.com/realms/<realm>`.

## Google

1. In the Google Cloud console create an OAuth client of type _Web application_ and add the callback as an authorized redirect URI.
2. `OIDC_ISSUER=https://accounts.google.com`, with the generated client ID and secret.
3. Google only allows HTTPS redirect URIs on real domains (plus `localhost` for testing). With a consumer Google account everyone with a Google login
   can reach the provider; access to OpenTrolley is still limited to invited people.

## Troubleshooting

| Symptom                                    | Check                                                                                   |
| ------------------------------------------ | --------------------------------------------------------------------------------------- |
| Server refuses to start after setting OIDC | All three of issuer, client ID and secret must be set; `PUBLIC_URL` or redirect URI too |
| `redirect_uri_mismatch` at the provider    | The registered URI differs from the effective redirect URI (scheme, host, path)         |
| Login succeeds but no account is created   | You need an invitation; ask an admin to create one and redeem it with SSO               |
| No SSO button on the sign-in screen        | OIDC is not fully configured; check the app logs at startup                             |
