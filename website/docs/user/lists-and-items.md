---
title: Lists and items
description: Create lists, add and edit items, check them off, archive and restore.
---

# Lists and items

Your household can have several named lists, such as Groceries, Market and Hardware. Every member sees every list; there are no hidden or
per-list memberships. What you may do depends on your [role](./household-and-roles.md).

## Lists

- **Create, rename, reorder** lists from the list overview (editors and above). Creating and renaming lists needs a connection.
- **Archive** a list to remove it from the default view without losing its items or history. Archived lists can be restored.
- **Delete** a list after confirmation. Deleted lists remain recoverable until the administrator's
  [retention](../admin/operations.md#retention) cleanup removes them permanently.

A new empty list points you straight at quick add.

## Items

An item needs only a name. Everything else is optional: quantity, unit, a note, a category and an icon.

- **Add** with the quick add field ([syntax](./quick-add.md)) or by tapping a suggestion.
- **Edit** a name, quantity, unit, note or category by opening the item. Editing never creates a duplicate.
- **Check** an item when it is in the trolley. Checked items move to a collapsible **Completed** section, newest first, and can be restored.
  Checking is not deleting.
- **Delete** an item; an **Undo** is offered right away. Deletions and edits are recorded in the activity feed.
- **Clear completed** removes all checked items at once. If you do nothing, the server cleans completed items up after the retention period
  (30 days by default).

When you add something that already exists on the list, OpenTrolley offers to increase the quantity instead of silently creating a
duplicate.

## Activity

The activity feed shows who added, changed, checked, restored or deleted something and when the **server** received it. Ordering is based on the server's
sequence, so a phone with a wrong clock cannot scramble the history. History is kept for 90 days by default.
