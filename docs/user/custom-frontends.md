# Custom frontends on desktop

> **Only use code you trust.** A custom frontend runs with your desktop permissions. It can read conversations, access connected environments and run commands. That includes changes made later by agents and other contributors. Use custom frontends at your own risk. See the [limits on T3 Tools’ liability](https://t3.codes/terms-of-service#liability).

Save drafts before switching. The window reloads while your agents keep running.

1. Use a compatible checkout, ideally the release tag matching **About T3 Code**. Follow the [development guide](https://github.com/pingdotgg/t3code/blob/main/docs/operations/00_development.md#first-checkout) and run `vp i`.
2. For live edits, run `vp run dev:web` from that checkout and copy the **Local** URL. For built files, run `vp build --watch` in `apps/web` and use the absolute path to `apps/web/dist`.
3. Choose **View → Use Custom Frontend…** (Alt shows the menu on Windows and Linux). Paste the URL or folder, then choose **Trust and Use**. This choice persists.

Keep `index.html` at the build root, desktop hash routing and the desktop bridge. Leave `VITE_HTTP_URL` and `VITE_WS_URL` unset. Rebuild against a matching tag after desktop updates.

The frontend inherits the desktop app’s T3 Connect settings by default. For another deployment, set the Clerk publishable key, JWT template and relay URL together. Use a desktop build configured for that deployment or it will block the Clerk sign-in scripts.

## Connect over Tailscale or a LAN

On the other machine, run `vp run dev:web --share` for Tailscale and use the HTTPS address of the shared web server. For a trusted LAN, run `vp dev --host <LAN-IP>` from `apps/web` and use the **Network** address. Only expose a development server to people you trust. Prefer HTTPS or Tailscale. Plain HTTP leaves source code and hot reload traffic visible to the network.

Paste the server’s root URL, without a path, pairing code or query string. Compare the fingerprint shown by T3 Code with the one printed in the development server’s terminal. Cancel if they differ. A new identity at a saved address needs your approval again.

## Switch back or recover

At startup, T3 Code silently opens the bundled frontend if the saved server is offline. Starting the server later won't switch the app back. T3 Code also falls back if a saved folder is missing or resolves to a different path.

Check **View** for the saved URL or path and **Saved frontend unavailable**. Start the server or verify the folder, then reselect it under **View → Use Custom Frontend…** and choose **Trust and Use**. For the same server, you can also restart T3 Code once it's online.

**View → Restore Bundled Frontend** clears your saved choice even if the custom page is blank or stuck.

## Install local UI changes without restarting R3

Run `node scripts/r3-live.mjs` (or `r3-live` if installed) with one of these commands:

- `apply <name> <file.css>` adds or replaces a named patch on the current published environment theme. This uses `t3 theme set`, including its validation and live repaint. It affects clients using that environment theme, not just the current window. `list` shows patches and `remove <name>` undoes one without removing the others.
- On older builds with **Effort display → Word**, `apply reasoning-dots scripts/reasoning-dots.css` styles English effort names without restarting. Use `remove reasoning-dots` to undo it. New builds have **Effort display → Dots** built in. Minimal, Low, Medium, High, Extra High and Max light zero through five dots respectively.
- `frontend apps/web/dist` publishes a complete trusted build. On Windows Nightly, `frontend bundled` or `frontend pending` copies the installed or locally staged renderer instead. Once, select the printed folder in **View → Use Custom Frontend…**. Future publications reload the window; save unsent work before publishing. `frontend rollback` switches back to the last published folder. To follow desktop upgrades again, restore the bundled frontend in **View**.
- Publishing a directory reuses byte-identical managed assets and skips the reload when nothing changed. Treat `current` and `previous` as read-only: edit the source build, not the linked files. Save unsent work before a changed build reloads the window. The desktop process and running agents stay up.
- `status` reports the saved frontend and any pending local desktop update. Publishing a frontend does not install a new server, desktop bridge, migration, or native dependency. Those still require a compatible desktop update.
