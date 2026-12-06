---
title: Getting started
description: Open the web app, install it as a PWA, or connect the iOS and Android apps to your server.
---

# Getting started

Ask the person who runs your household's server for its address (for example `https://lists.example.com`) and, unless you are the
first user, for an **invitation link**. OpenTrolley has no public sign-up: you can only join with an invitation.

## First user: set up the household

The very first visit to a brand-new server shows a one-time setup screen. It creates the household and the first **owner**
account. Setup can only be completed once; afterwards the setup screen disappears. Do it before exposing the server to anyone else.
Administrators: see [Install with Docker Compose](../admin/installation.md).

## Joining with an invitation

1. Open the invitation link you were given (or enter the code on the sign-in screen).
2. Choose **Create account** with your email address and a password, or, if the administrator enabled single sign-on,
   **Sign in with SSO**. See [Account and devices](./account-and-devices.md).
3. You land on the household's lists.

An invitation can be single-use or multi-use and expires. If it does not work, ask for a new one.

## Web app and installing it as a PWA

Open the server address in any modern browser. The web app is a **progressive web app**: you can install it so it opens like a normal app,
works offline and can show notifications.

- **Android (Chrome/Edge):** menu, **Install app** (or **Add to Home screen**).
- **iOS and iPadOS (Safari):** Share, **Add to Home Screen**. Web notifications on iOS only work for the installed app.
- **Desktop (Chrome/Edge):** the install icon in the address bar.

Installing is optional but recommended, especially for [notifications](./notifications.md) and
[offline use](./offline-and-sync.md).

## iOS and Android apps

The mobile apps talk to **your** server; there is no central account. The first time you open the app you add a server:

1. Tap **Add server**.
2. Either scan the **server QR code** shown by your administrator, or type the server address manually.
   The QR code only contains the server address and an optional display name, never a password or session.
3. Confirm. The app checks that the address is a real OpenTrolley server before continuing.
4. Sign in or accept an invitation.

You can add **several servers** (for example your own household and your parents') and switch between them. Each server profile keeps its
own sign-in, cached data, offline changes and notification settings, completely separate from the others. Removing a server profile
signs you out of it and deletes its data from the device (after a warning if some changes have not been synchronized yet).

:::note
Self-built apps need their own push configuration to deliver notifications. See [Notifications](./notifications.md).
:::

## What next

- [Lists and items](./lists-and-items.md)
- [Quick add syntax](./quick-add.md)
- [Shopping mode](./shopping-mode.md)
