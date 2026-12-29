import { useState } from "react";
import { T } from "gt-react";
import { ArrowUpCircleIcon, ChevronRightIcon } from "lucide-react";
import { useDesktopUpdateState } from "../../state/desktopUpdate";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";

export function LaunchUpdateNotice() {
  const version = useDesktopUpdateState()?.launchUpdateVersion;
  const [waiting, setWaiting] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!version) return null;
  return (
    <Popover>
      <PopoverTrigger className="no-drag flex w-full items-center gap-2 rounded-lg bg-sidebar-control-surface px-3 py-2 text-left hover:bg-sidebar-row-hover">
        <ArrowUpCircleIcon className="size-4 shrink-0 text-primary" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">
            <T>Update ready to install</T>
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            Nightly {version.split("-nightly.")[1]}
          </span>
        </span>
        <ChevronRightIcon className="size-3.5 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverPopup side="top" align="start" width="md">
        <PopoverTitle>
          <T>Update available</T>
        </PopoverTitle>
        <button
          type="button"
          className="mt-2 w-full rounded-md bg-primary px-3 py-2 text-primary-foreground disabled:opacity-60"
          disabled={waiting}
          onClick={async () => {
            setWaiting(true);
            setFailed(false);
            try {
              const result = await window.desktopBridge?.installUpdate(version);
              setFailed(!result?.accepted);
            } catch {
              setFailed(true);
            } finally {
              setWaiting(false);
            }
          }}
        >
          {waiting ? <T>Restarting…</T> : <T>Restart to update</T>}
        </button>
        {failed ? (
          <p role="alert" className="mt-2 text-sm text-muted-foreground">
            <T>
              Save your work, choose File → Exit, then reopen R3 Code from the Desktop or Start menu.
              Choose Update and open to install. Nothing installs on exit.
            </T>
          </p>
        ) : null}
      </PopoverPopup>
    </Popover>
  );
}
