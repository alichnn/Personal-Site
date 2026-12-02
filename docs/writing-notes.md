# Writing a note

Each note on the board by the campfire is one Markdown file in `content/notes/`.

## 1. Make the file

Create a file in `content/notes/`. Its name becomes the note's link, so use lowercase letters,
numbers and hyphens:

```
content/notes/first-week-at-rbc.md   →   alicechen.art/#notes/first-week-at-rbc
```

## 2. Add the front matter

Put these lines at the very top of the file:

```md
---
title: What a fraud model taught me about people
date: 2026-11-28
draft: false
---
```

| Field | What it does |
| --- | --- |
| `title` | Shown on the sticky note (up to three lines, then trimmed with "…") and at the top of the reading sheet. Required. |
| `date` | Written `YYYY-MM-DD`, optionally followed by a time: `2026-11-10 12:00PM` (also `4:40 pm` or `16:40`). Shown on the note as `2026/11/10 at 12:00 PM`. Sets the note's place on the board (newest on the left) and its "new" ember pin, which shows for 14 days after this date. Required. |
| `draft` | Optional. `true` keeps the note on your computer only: you'll see it with `npm run dev`, but it won't be published. Leave it out, or set `false`, to publish. |

If the title is missing, or the date or time doesn't exist, the build stops with a message naming the
file, so a broken note never goes live.

## 3. Write the post

Everything below the second `---` is the post, in Markdown:

```md
A paragraph is just text. Leave a blank line between paragraphs.

## A subheading

**Bold**, *italic*, and [a link](https://example.com). Links to other sites open in a new tab.

- A bulleted list
- Another item

1. A numbered list
2. Another item

> A quote.
```

Posts are text only: images and embedded videos aren't shown.

## 4. Check it

```bash
npm run dev
```

Open http://localhost:3000, scroll to the campfire, and click your note. The page reloads by itself
as you edit the file. To open a note directly, add its link to the address:
http://localhost:3000/#notes/first-week-at-rbc

## 5. Publish

Commit the file and push to `main`. The existing GitHub Actions workflow builds the site and
publishes it to alicechen.art, usually within a minute.

## Sample notes

A note with `sample: true` in its front matter behaves like a draft: it shows with `npm run dev` but
is never published. It's handy for trying out the board's look with placeholder text. To publish
it, change it to `sample: false` (or delete the line).

On the live site, the board stays hidden until at least one published note exists.
