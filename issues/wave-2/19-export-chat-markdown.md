---
title: "Export the current chat as a Markdown file"
labels:
  - "area: frontend"
  - "level: medium"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

Students want to keep a useful conversation in their notes or share it with a classmate. Copying messages one by one is slow and loses who said what.

## What to build

Add an Export button to the chat header. It downloads the open chat as a `.md` file, built in the browser from the messages already on screen.

## Acceptance criteria

- [ ] A pure function `chatToMarkdown(title, messages)` in `client/src/utils/chatMarkdown.ts` returns `# {title}` followed by each message under `## You` or `## Assistant`, in order. Assistant messages that used tools add a line such as `_Tools used: calculator, current_time_`. Message text is copied as is.
- [ ] A function in the same file turns the title into a safe file name: lowercase, letters, digits and hyphens only, at most 60 characters, ending in `.md`, falling back to `chat.md`.
- [ ] `AppHeader` shows an icon button labelled `Export chat as Markdown` that downloads the file with a `Blob` of type `text/markdown`, then revokes the object URL.
- [ ] The button is disabled when there are no messages or a reply is still streaming.
- [ ] A `download` icon is added to `Icon.tsx`, and styling uses only theme tokens.
- [ ] `client/src/utils/chatMarkdown.test.ts` covers the Markdown output, tool lines and file names. `client/src/components/AppHeader.test.tsx` covers the disabled state and one download, with `URL.createObjectURL` and `URL.revokeObjectURL` stubbed.
- [ ] No server change, and `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `client/`.

## Files you'll probably touch

- `client/src/utils/chatMarkdown.ts` (new folder)
- `client/src/utils/chatMarkdown.test.ts`
- `client/src/components/AppHeader.tsx`
- `client/src/components/AppHeader.test.tsx`
- `client/src/components/Icon.tsx`
- `client/src/pages/ChatPage.tsx` (only the `<AppHeader … />` line)

## Out of scope

- PDF, HTML or JSON export, exporting every chat, server-side export and importing chats.
- This issue is independent; do not make it depend on another wave issue.

## Hints

- The `Message` type in `client/src/api/chats.ts` is `{ id, role, content, toolsUsed? }`.
- Download pattern: `const url = URL.createObjectURL(blob)`, create an `<a>` with `href` and `download`, call `click()`, then `URL.revokeObjectURL(url)`.
- `ChatPage` already has `messages`, `title` and `busy`; pass what the header needs on its one `<AppHeader … />` line.
- **Collision note:** several wave-1 chat issues (rename, delete, search, stop, regenerate, AI title) also edit `ChatPage.tsx`. Change only the `<AppHeader … />` line there and rebase before asking for review.
