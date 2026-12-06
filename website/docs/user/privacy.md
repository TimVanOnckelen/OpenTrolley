---
title: Privacy and data
description: What data exists, who can see it and the external services involved.
---

# Privacy and data

OpenTrolley is built for people who want to keep their shopping data to themselves.

## What the server stores

Household and member records (names, email addresses, roles), lists, items, categories, favorites, recents, activity history, sessions and push registrations. Passwords are
stored only as Argon2id hashes. All of it lives in the PostgreSQL database that **your administrator** runs.

## What it does not do

- No analytics, tracking, advertising or telemetry, and no calls to the project's own servers.
- No third-party trackers, external fonts or CDNs; the catalog ships with the app.

## No end-to-end encryption

Data is encrypted in transit when the server is behind HTTPS, but **the server and its administrator can read all lists, items, notes and member names**, and so can anyone who obtains
the database or its backups. Choose an administrator and hosting you trust.

## External services

| Service                                       | When                               | What they can see                                           |
| --------------------------------------------- | ---------------------------------- | ----------------------------------------------------------- |
| Browser push service (Google, Mozilla, Apple) | You enable Web Push                | Delivery metadata; the content is encrypted to your browser |
| Expo Push Service, Apple APNs, Google FCM     | A mobile device registers for push | Notification title and text, device token                   |
| Your OIDC provider                            | You sign in with single sign-on    | That you signed in to this server                           |

A server where nobody enabled push never contacts these services. Administrators can disable all notifications.

## Your data, your copy

An owner can download a full **JSON backup** of the household at any time, in a [documented format](/developers/backup-format). Backups never contain passwords, sessions,
tokens or push credentials. If you are removed from a household, your earlier contributions keep showing your name in the history.
