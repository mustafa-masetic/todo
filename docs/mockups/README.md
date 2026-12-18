# VerityGate Tasks mockups

These mockups are the source of truth for the layout and look of the rebuild. Open `index.html` in a browser to click through every screen. The bar at the bottom right switches screens and the theme. Add `?shot` to the URL to hide that bar. The PNGs in `png/` show every screen in light and dark at 1440px wide.

## Screens

| File | Route in mockup | What it shows |
|---|---|---|
| 01-sign-in | `#sign-in` | Sign in. There is no public sign-up. |
| 02-projects, 02b | `#projects` | Project cards with open / in review / done counts. 02b: the New project dialog. |
| 03-issue-list, 03b | `#vg` | Status filter chips, quick add, issues grouped by status (Review first, "waits for you"). 03b: an empty project. |
| 04-issue-detail, 04b | `#vg-4` | Rendered markdown with clickable checklists, comments, a properties card, history, and Edit and Delete buttons. 04b: edit mode. |
| 05-board, 05b, 05c | `#vg-board` | Kanban board. Grab the whole card (no handle) and drop it on a column to change status. Each column scrolls on its own, has a `…` menu (Hide column; Done also has Order completed by recency) and a `+` that opens the New issue dialog with that status. Review is the only purple column. 05b: dragging, target column highlighted. 05c: the New issue dialog. |
| 06-users, 06b | `#users` | Dashboard › Users: global roles, deactivate and reactivate. 06b: the New user dialog. |
| 07-project-members | `#vg-members` | The project's Members tab: add a member, change their role, remove them. |
| 08-dashboard-overview | `#dashboard` | Counts and recent changes from the change log. |
| 09-dashboard-projects, 09b | `#dashboard-projects` | All projects. 09b: delete a project by typing its key. |
| 10-dashboard-issues, 10b | `#dashboard-issues` | Issues across all projects, with search and filters, multi-select and bulk delete. 10b: the confirm dialog. |
| 11-account-menu | avatar click | Name, email and role, then Dashboard, Change password, Theme and Sign out. |

## Shell

- The header is 56px high and sticky, on the surface colour with a bottom border. Brand on the left, then breadcrumbs (`Projects › Project › VG-4`). On the right: the `Dashboard` link (owners only) and a 32px avatar button that opens the account menu. No other controls go in the header.
- The page is at most 1200px wide, with 32px 24px padding. The board is at most 1440px wide.
- Each page header has a mono uppercase kicker (`// vg · issues`), then an H1 at 30px. Project and dashboard views use underline tabs under the title: 2px in the text colour for the active tab, muted for the others.

## Colours

| Token | Light | Dark | Use |
|---|---|---|---|
| bg | #F0EEEA | #171716 | page |
| surface | #FAF9F7 | #212120 | cards, header, inputs |
| elevated | #E9E6E1 | #2B2B2A | hover, chips, board columns (55%) |
| border | #DEDAD3 | #333331 | 1px borders |
| text | #18181A | #EDEBE7 | text, selected chip background |
| muted | #5C5955 | #A4A19B | secondary text, keys, dates |
| action (teal) | #1F6F78 | #6CC5CE | primary buttons, links, focus |
| identity (purple) | #5E3DB3 | #B29CF3 | Review only (tint 13%) |
| danger | #B3261E | #F2867E | delete |

- Teal and purple never touch.
- No coloured left accent bars anywhere.

## Type

- **Space Grotesk 700** for headings.
- **Sen** for UI and body text, at 15px with a line height of 1.55.
- **JetBrains Mono** for issue keys, dates, counts and kickers. Kickers are uppercase, 12px, with letter spacing of .1em.

## Shape and spacing

- **Radii:** inputs and buttons are 8px, cards and dialogs 12px, chips and pills fully round.
- **Controls:** buttons and inputs are 38px high. Chips are 32px.
- **Lists:** list rows are 46px high, inside one card per status group, separated by 1px lines.
- **Board:** gaps are 12px. A column has 10px padding, a soft elevated tint and a 1.5px transparent border, and is at most `100vh - 250px` high. Its header (status icon, name, count, `…` and `+` icon buttons, 26px) stays on top and the card list scrolls on its own. The scrollbar is thin and transparent; it shows only while the list scrolls (fades 0.9s after) or while the pointer is over the column. Hidden columns come back from a "Hidden columns" row under the board. Empty columns stay visible, because they are drop targets.
- **Card:** 12px padding: key (with priority on the right when set), title, labels when set, then checklist progress on the left and the date on the right. No drag handle and no hover colour change.
- **Drag and drop:** the whole card is the grab area; a drag starts after 5px of pointer movement, so a click still opens the issue. The card follows the pointer unchanged in colour, lifted with the large shadow and scaled 1.02. Its old place keeps a dashed empty slot of the same height. The column under the pointer (not the source) gets a 12% action tint and a solid action-colour border (variant A). Dropping changes the status and logs the move; Esc cancels.
- **New issue dialog:** title field (Space Grotesk 19px), markdown description, then chips for status (preset to the column), priority and labels. Footer: "Create more" switch and the primary "Create issue" button. Enter or Ctrl+Enter creates; with Create more on, the dialog stays open and clears.
- **Issue detail:** two columns, the main column and a 300px sticky side column with a gap of 32px.
- **Dates:** `Dec 16` in lists and cards, `Dec 16, 20:44` in history and comments.
