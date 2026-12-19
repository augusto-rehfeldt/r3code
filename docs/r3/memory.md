# R3 Code memory: Electron, Tauri, and what to optimize

Measured on Windows 11 on 2026-12-16 with R3 Code (Nightly) 0.1.17 (Electron 44). "Private" is
private bytes per process; "working set" counts shared pages once per process, so it overstates
totals.

## Where R3 Code's memory goes

A running R3 Code is six or seven processes. Private MB, sampled every minute for 17 minutes
while agents were working:

| Process                            | Private MB               | Notes                                                                |
| ---------------------------------- | ------------------------ | -------------------------------------------------------------------- |
| Backend server (Node, in Electron) | 460–660                  | Rises and falls with agent activity; garbage collection, not a leak. |
| GPU process                        | 400–620                  | Compositing for every window and preview.                            |
| Renderer (main window)             | 300–360                  | The web app.                                                         |
| Second renderer                    | 500–630                  | Only while a popout or preview window is open.                       |
| Main process                       | 155                      | The Electron main bundle (6.3 MB of JavaScript).                     |
| Network service                    | 20–25                    |                                                                      |
| Audio service                      | ~60 (116 MB working set) | Starts with the first notification sound, then stays.                |

Total: about 1.4 GB private with one window, about 2 GB with a popout open.

## Would Tauri save RAM?

Not enough to be worth it. Tauri on Windows renders with WebView2, which is Chromium too: it
starts the same browser, GPU, network and renderer processes Electron does.

Two minimal shells loading the same page, hidden, four runs each:

| Shell                                | Processes | Private MB | Working set MB |
| ------------------------------------ | --------- | ---------- | -------------- |
| Electron 44 (`BrowserWindow`)        | 4         | 220–235    | 375–383        |
| wry 0.53 + WebView2 (Tauri's engine) | 7–8       | 204–220    | 418–447        |

WebView2 is about 14 MB lighter in private memory and about 55 MB heavier in working set.

In R3 Code, Tauri could only replace the Electron main process (155 MB) with a Rust host (about
5 MB) plus WebView2's browser process (about 37 MB). The rest stays:

- The backend is a Node program. Tauri would run it as a sidecar Node, so its 460–660 MB stays.
- The renderer and GPU processes are the same Chromium either way.

Best case: about 110 MB saved out of 1.4 GB (8%). The cost is rewriting `apps/desktop` (196
files, about 54,000 lines) against Tauri's APIs. That includes the preview browser built on
`WebContentsView` and driven over the Chrome DevTools Protocol, the updater, Clerk sign-in,
passkeys and the snapshot tools. On macOS and Linux, Tauri uses WebKit instead of Chromium, so
the preview browser and its automation would need a second implementation.

## What would save memory

Largest first:

1. **Close popouts and previews you are not using.** Each extra window is a full renderer of
   500–630 MB and adds GPU memory.
2. **Backend heap.** At 460–660 MB it is the largest process. Find what it holds before tuning
   V8 flags: a cap such as `--max-old-space-size` would only trade memory for garbage-collection
   pauses. The server's heap snapshot trigger (`apps/server/src/observability/HeapSnapshot.ts`)
   listens for `SIGUSR2`, which Windows does not have, so Windows users cannot take one today. A
   trigger that works on Windows is the first step.
3. **Electron main bundle.** `main.cjs` is one 6.3 MB bundle that loads at startup. It includes
   `undici` and other libraries Node already provides. Splitting rarely used features (snapshot
   tools, preview browser import, Clerk) into chunks loaded on first use would shrink the main
   process. The main process is 155 MB private; a bare Electron main is 36 MB.

Tested and ruled out: suspending the notification sound's `AudioContext` between sounds. The
audio service stays at the same size, and an idle running context costs no measurable CPU.
