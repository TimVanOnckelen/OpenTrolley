---
title: Offline behavior and sync states
description: What works without a connection, what does not, and what the sync indicator means.
---

# Offline behavior and sync states

A device you are signed in on keeps a copy of your lists, items, categories and the catalog. You can keep using it with no connection at all.

## What works offline

- View lists and items.
- Add, edit, reorder, check, restore and delete items.
- Quick add and suggestions (the catalog is stored on the device).

Your changes are written to an on-device queue first, so they **survive closing the app or restarting the phone**, and are sent to the server automatically when a
connection returns. Sending a change twice is harmless.

## What needs a connection

Creating or renaming lists, administering categories, managing members and invitations, and changing server settings. The app tells you ("This needs a
connection.") before you lose any work.

## Sync states

The sync indicator shows the state of the device:

| Message                                      | Meaning                                                                    |
| -------------------------------------------- | -------------------------------------------------------------------------- |
| All changes saved                            | Everything is on the server.                                               |
| Syncing...                                   | Sending or receiving changes.                                              |
| N changes waiting to sync                    | Changes are queued on the device (the items show "Waiting to sync").       |
| Offline. Changes are saved on this device.   | No connection; you can keep working.                                       |
| Sync problem. Retrying automatically.        | A temporary error; the app retries with growing delays.                    |
| Your session expired. Sign in again to sync. | Sign in again; queued changes are kept and sent afterwards.                |
| Refreshing from the server...                | The device was offline so long that it re-downloads the lists (see below). |

## Conflicts

If two people change the same item while offline, the result is merged per field: a new quantity from you and a note from someone else both survive.
When both change the **same** field, the change that happened last wins (decided by a logical clock, not by your phone's wall clock). Deleting an item and editing it
at the same time is resolved by the same rules, so unrelated edits are never discarded wholesale.

## Rejected changes

Sometimes the server must refuse a change, for example because your role changed, or the list was deleted on another device. Such changes are **never silently dropped**.
The app shows a banner and a **Changes that could not be synced** screen with the reason and the option to try again or dismiss.

## Very long offline periods

The server remembers deletions for a limited time (30 days by default). A device that was offline longer than that downloads a fresh copy and tells you so. Items you created
while offline are still sent, not duplicated.

## Signing out

Signing out or removing a server profile warns you if some changes have not been synchronized yet, then deletes the cached data and credentials from the device.
