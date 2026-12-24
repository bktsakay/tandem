# Tandem

**A Windows desktop app for [Claude Code](https://claude.com/claude-code) that lets you use several Claude accounts side by side**, in a chat-style window instead of a terminal.

Sessions and accounts on the left, the conversation in the middle, context and changes on the right.

![Tandem main window: sessions grouped by project on the left, a conversation in the middle, environment, changes and to-dos on the right](docs/main.png)

*All screenshots use made-up sample data.*

> **Not an Anthropic product.** Tandem is an independent, unofficial tool. It is not affiliated with or endorsed by
> Anthropic. "Claude" and "Claude Code" are trademarks of Anthropic. Tandem only runs the official `claude` command
> already installed on your computer; your use of Claude Code through it is subject to Anthropic's terms.

## How it handles your accounts

Tandem runs the official `claude` CLI underneath and never sees your credentials. Signing in and out goes through
Claude Code's own `claude auth login` / `claude auth logout`, in your browser. Passwords and tokens never enter the app.

The only thing that separates one account from another is the config folder handed to that account's process:

| Account | Config folder |
|---|---|
| Account 1 | `~/.claude` (Claude Code's default; no variable is set) |
| Account 2 | `~/.claude-hesap2` (`CLAUDE_CONFIG_DIR` is set for that process only) |
| Every account you add | `~/.claude-hesap3`, `~/.claude-hesap4`, … |

Conversation records are the one thing the accounts share: each extra account's `projects` folder is a link (junction) to
`~/.claude/projects`. A conversation an account started in the Claude desktop app or with plain `claude` therefore shows up
in that account's Tandem sessions too and continues in the same file. Each list still shows only the conversations of its
own account, and a conversation that is open in one account's session cannot be opened in another's at the same time.
Records that were already in an account's folder are moved into the shared one; nothing is overwritten (a file whose name
is already taken stays behind in `projects.eski`).

## Install

You need **Windows 10 or 11**, [Node.js](https://nodejs.org) and [Claude Code](https://claude.com/claude-code) (the `claude` command).

1. Download the repository (green **Code** button › **Download ZIP**) and unpack it, or `git clone` it.
2. Double-click **`kur.cmd`**. It installs the dependencies, downloads the window component (the WebView2 SDK, signed by
   Microsoft, from nuget.org) and puts a **Tandem** shortcut on your desktop.
3. Double-click the shortcut.

To install by hand: `npm install`, `npm run pencere`, then `npm run kisayol`. If you move the folder, run
`npm run kisayol` again.

The interface is available in English and Turkish. On first launch it follows your Windows language; change it any time
in Settings (⚙, top left) › General › Language.

## First run

1. Click the account row at the bottom left and choose **Sign in**. Claude's sign-in page opens in your browser. If the
   page gives you a code, paste it into the sign-in window and press Enter. You do this once per account.
2. Click **New session** and pick a project folder. Claude works in that folder.
3. Type in the box at the bottom. `Enter` sends, `Shift+Enter` starts a new line, `Esc` stops Claude.

A short intro tour opens the first time; you can reopen it from Settings or the command palette.

## Features

### Permission cards and a live to-do list

When Claude wants to run a command or change a file, a card appears in the conversation and says what it wants in plain
words. With an empty message box, `Enter` allows and `Esc` denies. Claude's plan for the task is shown above the message
box and in the right panel, and updates as it works.

![A permission card asking to run "npm test -- cart", with the to-do list showing the step in progress](docs/permission.png)

### Review changes before you accept them

Clicking a changed file opens a line-numbered diff with syntax colors. Click a line number to leave a note, then send all
notes to Claude in one message. **Revert file** restores a single file to the last commit.

![The diff view of cart.js with removed and added lines and a review note being written](docs/review.png)

### Two sessions side by side

`Ctrl+\` shows two sessions at once, from the same account or from different ones. The pane you click becomes the active
one; the header and the right panel follow it.

![Two conversations shown next to each other](docs/split.png)

### Your earlier Claude Code conversations

The conversations Claude Code has stored on this computer are listed under their project folders, with the names they
have in Claude Code. Click one and it continues where it left off. If another account used the same config folder, its
conversations are hidden.

![The Claude Code conversations dialog listing earlier conversations grouped by project](docs/conversations.png)

Press `Enter` in the search box to search *inside* the conversations, not just their names.

![Search results showing the matching sentence from an earlier conversation](docs/search.png)

### Usage and limits

A ring next to each account shows its fullest limit. Clicking it shows the 5-hour and weekly limits, when they reset, and
a chart of the last seven days. When a limit is reached, you can be notified at reset time or have your last message
re-sent automatically.

![The usage dialog with limit bars, reset times and a seven-day line chart](docs/usage.png)

### What is filling the context

Click **Context** in the right panel to see where the context window goes: system prompt, tools, memory and instruction
files, skills, and messages.

![The context breakdown with token counts per category](docs/context.png)

### A queue for messages you type while Claude works

Messages typed during a turn wait above the message box. Edit them, remove them, or send one right away. The next one is
sent when the turn ends.

![Two queued messages above the message box while Claude is working](docs/queue.png)

### Command palette and shortcuts

`Ctrl+K` searches every session and every action. `Ctrl+/` lists all shortcuts.

![The command palette listing sessions and actions](docs/palette.png)

### Settings, themes, and Claude Code defaults

Dark, light or system theme; text size; conversation width; send key. A second tab edits Claude Code's own defaults for
each account (model, effort, permission mode), another manages permission rules, and another adds or removes connectors
(MCP servers).

![The settings dialog, General tab](docs/settings.png)

![The main window in the light theme](docs/light.png)

### Claude chat in its own window

The chat button in the Chat / Code switch at the top left opens claude.ai chat in a separate window dedicated to the
selected account. It is claude.ai itself, in its own browser profile: you sign in there once per account, and Tandem
does not touch the page. If you prefer, an account can open chat in your normal browser instead.

### And more

- **Sessions:** grouped by project, with live status. Drag a session to *Pinned* to pin and order it; drag a folder header
  to reorder projects; hide a folder from its menu.
- **Git worktrees:** start a session in its own branch and folder so two sessions in the same repository do not clash.
- **Branch and pull request:** the current branch is shown in the header. With the GitHub CLI (`gh`) installed, the open
  pull request and its checks appear in the right panel; otherwise there is an "Open a PR" link.
- **Message box:** `/` commands, `@` files, image paste and drag-and-drop, saved prompts, and drafts kept per session.
- **Conversation:** streamed replies, grouped tool calls, search (`Ctrl+F`), message times, image preview, and long
  histories loaded in parts.
- **Images from Claude:** when Claude puts an image file in its reply (`![chart](C:/work/chart.png)`), the picture is
  shown in the conversation, and images returned by a tool (a picture it read, a screenshot) appear in that tool's card.
  Click to enlarge; right-click to copy the image, copy its path or show it in its folder.
- **Folder defaults:** make one session's model, effort and permission mode the default for its folder.
- **Idle sessions:** an unused session's Claude process is stopped after a while to free memory, and resumes when you
  come back to it.
- **Background mode (optional):** closing the window keeps Tandem in the system tray so Claude keeps working and
  notifications keep arriving.
- **Also:** terminal pane (`Ctrl+J`), Remote Control toggle, Windows notifications, resizable panels, custom right-click
  menus, a warning when the same conversation is open somewhere else, and an update check.

## Good to know

- **Why not Electron:** on machines with Windows Smart App Control, unsigned `electron.exe` is blocked (official Electron
  builds are unsigned). So Tandem is a small local server running on your installed Node.js plus a window opened with
  Windows' own WebView2 component, started from PowerShell. For the same reason there is no single-file installer.
- **The window** has no title bar; minimize, maximize and close are in the app's top row, and you drag the window by that
  row. It cannot be resized from its top edge (the other edges work). Without the WebView2 files, Tandem falls back to an
  Edge app window with a normal title bar.
- **Security:** the server listens on `127.0.0.1` only and rejects requests that do not carry the token generated at each
  launch. When the window closes, the server and the running Claude processes stop too (unless background mode is on).
- **Your data:** the account list, sessions and conversation history live in `~/.claude-ikili`, along with the window's own
  browser data. Your normal browser profile is not touched.
- **Updates:** once a day Tandem looks at this repository on GitHub to see whether a newer version exists. No personal
  information is sent, and you can turn the check off in Settings.
- **Desktop app session list (off by default):** if you turn it on, Tandem reads, read-only, the Claude desktop app's
  own session list to get exact account ownership, pins and archive state. This relies on an undocumented layout and may
  stop working when that app updates.
- **Images:** so that Claude knows how to show a picture here, Tandem adds a short note to Claude Code's system prompt
  (`--append-system-prompt-file`; the text is `src/interface-note.txt`). A copy of every picture shown is kept with the
  session in `~/.claude-ikili/gorseller`, so the conversation still shows it after the original file changes or is
  deleted; the copies are removed when the session is closed. Images at remote addresses are never loaded on their own:
  they stay as links, because loading one would send whatever is in its address without you seeing it.
- **Models:** the model menu lists what your installed Claude Code reports, which can lag behind newly released
  models. Pick "Another model…" and type a name such as `Opus 5.6` (or a full model ID); Claude Code accepts it if your
  account has that model, and Tandem keeps it in the menu.
- **Effort** can only be set when Claude Code starts, so changing it restarts Claude in the background on the same
  conversation.
- **Same conversation in two places:** opening an earlier conversation continues the same Claude Code record. If it is
  also open in another app, both write to it; Tandem warns you when it sees that.

## Development

```powershell
npm start
```

```powershell
npm test
```

The tests start the server without a window against a fake `claude` and cover a message-and-permission turn, account
separation, settings persistence, earlier conversations, worktrees, malformed requests, a damaged settings file and more.

```powershell
npm run test:ui
```

The interface sweep opens the real window (it stays on screen for a few minutes and closes itself) and drives every
feature against the same fake `claude`: permissions, the queue, review notes, settings, split view, stopping and crashing
turns, hostile content, a narrow window, both languages, and text contrast in both themes. Any uncaught error on the page
fails the case that caused it. Set `TANDEM_UI_SHOTS` to a folder to keep a screenshot of every case.

If the server ever hits an unexpected error it keeps running and writes the details to `hata.log` in the data folder
(`~/.claude-ikili`).

| Where | What |
|---|---|
| `src/server.js` | Local server: page, API, WebSocket, accounts, opening the window, the sign-in terminal |
| `src/claude.js` | Running `claude` in chat mode (stream-json), permission and control messages |
| `src/project.js`, `src/convsearch.js` | Git summary and diffs, worktrees, reading and searching Claude Code's conversation records |
| `src/usage.js` | Reading usage and limits: cache, history, lightweight helper process |
| `src/settingsapi.js`, `src/ccsettings.js` | Claude Code settings files, permission rules, connectors |
| `src/extraapi.js`, `src/shell.js`, `src/desktopindex.js` | Worktrees, file revert, claude.ai window, pull request status, updates, shell helpers |
| `src/terminal.js` | Terminal pane |
| `src/renderer/` | The interface: one small file per area (chat, composer, sidebar, right panel, dialogs, settings, …) |
| `src/renderer/i18n.js` | English strings (the code is written in Turkish) |
| `scripts/` | The WebView2 window, desktop shortcut and Windows folder dialog scripts |
| `test/` | Unit and end-to-end tests, the fake `claude` |

## Türkçe

Tandem, Claude Code'u birden çok Claude hesabıyla aynı bilgisayarda, terminal yerine sohbet görünümünde kullanmak için
gayriresmi bir Windows uygulamasıdır. Arayüz Türkçe ve İngilizce'dir; ilk açılışta Windows diline göre seçilir ve
Ayarlar › Genel › Dil'den değiştirilir. Kurulum için depoyu indirip `kur.cmd` dosyasına çift tıklaman yeterlidir.

## License

[MIT](LICENSE)
