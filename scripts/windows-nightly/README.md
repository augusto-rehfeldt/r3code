# R3 local Windows Nightly pipeline

This is the local build-host configuration, not a requirement for ordinary R3 releases.
`sync.py` runs from the existing **R3 Nightly compatibility pull** scheduled task.
It looks up the newest official T3 Nightly tag and latest dated R3 integration branch,
combines them with `refs/r3-sync/verified-nightly`, and never checks out or resets a
working tree. Initialize that ref to the last verified integration commit. A conflict
stops the job; check `%LOCALAPPDATA%\R3NightlyStage\sync.log`. `--check` fetches
and tests the merge without building, advancing the verified ref or creating a ticket.

Host prerequisites: `E:\python\r3code` checkout, `C:\Python314` with psutil and PyYAML,
7-Zip, the user RAM guard, and `r3build` WSL with the Node installation in `/opt/node`,
`~/int29` resource monitor binaries and the pinned Ubuntu zip binary as `zip-linux`
next to `E:\wsl-build-logs\continuous\build.sh` and `verify.py`. The launcher and ticket
writer are the host's `R3NightlyStage\Launch.py` and `E:\wsl-build-logs\local-nightly.py`.

The scheduled job waits up to three hours for build resources, runs focused tests,
packages the app and both CLIs, verifies them and stages a ticket. It never publishes,
restarts R3 or replaces a pending ticket. Source commits remain under refs/r3-sync/builds/.
The sidebar passes only the expected version to local IPC. `Restart.py` lives beside
`Launch.py`, asks for confirmation and waits for idle before closing the original
window normally. The launcher's lock, checksum and post-install checks still apply.
The existing shortcut remains available if the local helper is unavailable.
