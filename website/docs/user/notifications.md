---
title: Notifications
description: Web Push and mobile push, what you receive and how to control it.
---

# Notifications

Notifications are optional and always best-effort: the app works the same if you decline them, and a delayed or missing notification never means lost data.

## What you can be notified about

Choose globally and per event type: invitations and membership changes, items **added**, items **changed**, items **checked or restored**, and a list being
**cleared or deleted**. You never get a notification for your own actions, and a burst of related changes (typing, reordering) is collapsed into one message.

Notifications deliberately contain very little. By default they say what happened and where; showing item names is a preference you can switch on or off.
They never contain passwords, tokens, invitation secrets or recovery links.

## Web (PWA)

1. Open the web app over HTTPS, go to the notification settings and enable them. Your browser asks for permission.
2. **iOS:** first install the app with Share, Add to Home Screen. Web notifications only work for the installed app.

Web Push goes through your browser vendor's push service (Google, Mozilla or Apple). The message is encrypted end to end between the server and your browser; the vendor only sees
delivery metadata.

## iOS and Android apps

The app asks for the system permission only after you opt in on the **Notifications** screen of a server. Each server profile registers separately, so you can enable
notifications for one household and not for another. Tapping a notification opens the list on the right server.

Mobile push is delivered through the **Expo Push Service**, which relays to Apple (APNs) and Google (FCM). Expo, Apple and Google can therefore see the notification text and your
device token. See [Privacy](./privacy.md). If the server administrator turned notifications off, nothing is sent.

If you built the app yourself, push needs your own Expo (EAS) project; without it the app tells you push is unavailable.

## Troubleshooting

- Nothing arrives: check the event type is enabled, you are not the person who made the change, and the short collapse window has passed.
- iOS: install the PWA to the Home Screen first.
- Revoking a session or signing out removes that device's push registration.
- Administrators: see [Notifications and push](../admin/notifications.md).
