# Accessibility, Wave 7B

axe-core (WCAG 2.0 to 2.2 A and AA, and best practice) on 17 admin screens and the portal address, at 375 and 1440 px, as admin. The portal was opened without a client's sign-in.

| Found | Now |
| --- | --- |
| Account menu had no name on a phone | Named |
| Spoken names differed from the visible text (dashboard, tasks, demos) | Same text |
| Finance rows lost their link role | The project name is the link and covers the row |
| Skipped heading levels on folders and production figures | Corrected |
| Links and buttons smaller than 24 px | At least 24 px, except two below |
| Secondary text contrast, calculated on the panel colours: 4.5 to 5.8 | 5.6 to 7.4, in all four themes |

axe still reports the finance ring (1.8). That is a wrong reading: it takes the legend colour of the ring for the background; the text stands on black.

**Keyboard, tried in the browser:** "Add task" opens with Enter, focus moves in and stays in, Escape closes and returns focus to the button. Every task has a menu to move it without dragging.

**Not verified:** screen readers, other dialogs by keyboard, text at 200%, high contrast mode, and the portal signed in. axe could not decide contrast where text lies over gradients (77 to 291 places per page). The collected-amount slider is 22 px high, and the portal's mail link 23 px.
