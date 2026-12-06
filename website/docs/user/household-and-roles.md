---
title: Household, roles and invitations
description: Who can do what, and how to invite people.
---

# Household, roles and invitations

One server hosts one **household**. Roles apply to the whole household, not per list.

| Capability                                             | Owner | Admin | Editor | Viewer |
| ------------------------------------------------------ | :---: | :---: | :----: | :----: |
| View household lists and activity                      |  Yes  |  Yes  |  Yes   |  Yes   |
| Create, rename, and archive lists                      |  Yes  |  Yes  |  Yes   |   No   |
| Add, edit, reorder, check, and restore items           |  Yes  |  Yes  |  Yes   |   No   |
| Manage own favorites, notifications, and sessions      |  Yes  |  Yes  |  Yes   |  Yes   |
| Manage household category defaults                     |  Yes  |  Yes  |   No   |   No   |
| Create/revoke invitations and manage non-owner members |  Yes  |  Yes  |   No   |   No   |
| Configure OIDC, push, and retention                    |  Yes  |  Yes  |   No   |   No   |
| Export full backup                                     |  Yes  |  No   |   No   |   No   |
| Restore a fresh server or transfer ownership           |  Yes  |  No   |   No   |   No   |

The server enforces these rules on every request; hiding a button in the app is never the only protection. The last owner cannot leave, be demoted or be disabled
before ownership is transferred.

## Inviting someone (owners and admins)

1. Open **Admin** (`/admin`) and go to invitations.
2. Choose a role, whether the link is single-use or multi-use, and when it expires.
3. Copy the link or code and send it to the person yourself. OpenTrolley sends no email.
4. You can revoke an invitation at any time.

New people create a local account or, if enabled, sign in with your single sign-on provider. An SSO login without a valid invitation does not create an account.

## Removing members

Removing a member stops all access immediately and revokes their sessions and push registrations. Their past additions keep showing their name in the history.
