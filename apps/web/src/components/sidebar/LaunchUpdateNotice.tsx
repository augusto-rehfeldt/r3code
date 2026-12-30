import { useState } from "react";
import { T, useGT } from "gt-react";
import { ArrowUpCircleIcon, ChevronRightIcon } from "lucide-react";
import { useDesktopUpdateState } from "../../state/desktopUpdate";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import {
  AlertDialog,
  AlertDialogPopup,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogClose,
} from "../ui/alert-dialog";

export function LaunchUpdateNotice() {
  const update = useDesktopUpdateState();
  const version = update?.launchUpdateVersion;
  if (!version) {
    return null;
  }
  return (
    <LaunchRestart
      key={version}
      version={version}
      failed={update.launchFailed === true}
      startup={update.launchUpdateAtStartup === true}
      busy={update.launchWaitingForWork === true}
    />
  );
}

function LaunchRestart({
  version,
  failed,
  startup,
  busy,
}: {
  version: string;
  failed: boolean;
  startup: boolean;
  busy: boolean;
}) {
  const gt = useGT();
  const bridge = window.desktopBridge;
  const legacy = !bridge?.restartStagedNow && !bridge?.restartAfterAgents;
  const immediate = legacy || !!bridge?.restartStagedNow;
  const [open, setOpen] = useState(startup);
  const [status, setStatus] = useState<"idle" | "waiting" | "failed">(failed ? "failed" : "idle");
  const waiting = status === "waiting";

  async function restart() {
    setOpen(false);
    setStatus("waiting");
    // Old desktop IPC cannot distinguish a confirmed click from an old sidebar shortcut.
    const previousTitle = document.title;
    const restartTitle = `R3 Code · Restart Nightly ${version}`;
    if (legacy) document.title = restartTitle;
    try {
      const result = bridge?.restartStagedNow
        ? await bridge.restartStagedNow(version)
        : bridge?.restartAfterAgents
          ? await bridge.restartAfterAgents(version)
          : await bridge?.installUpdate(version);
      setStatus(result?.accepted ? "idle" : "failed");
    } catch {
      setStatus("failed");
    }
    if (legacy && document.title === restartTitle) document.title = previousTitle;
  }

  return (
    <div className="[-webkit-app-region:no-drag]">
      <button
        type="button"
        className="group/update flex w-full cursor-pointer items-center gap-2.5 rounded-xl border border-primary/20 bg-primary/5 px-2.5 py-2 text-start transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring enabled:hover:border-primary/40 enabled:hover:bg-primary/10 enabled:active:bg-primary/15 disabled:cursor-progress motion-safe:transition-[background-color,border-color,scale] motion-safe:enabled:active:scale-[0.98]"
        aria-expanded={open}
        disabled={waiting}
        aria-busy={waiting}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {waiting ? (
          <Spinner size="md" />
        ) : (
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/10 text-primary motion-safe:transition-transform motion-safe:group-hover/update:-translate-y-0.5 motion-safe:group-active/update:translate-y-0">
            <ArrowUpCircleIcon className="size-5" />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">
            {waiting ? (
              busy && !immediate ? (
                <T>Waiting for agents…</T>
              ) : (
                <T>Restarting…</T>
              )
            ) : (
              <T>Update ready to install</T>
            )}
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            {waiting ? (
              <T>Install time: 1–2 minutes</T>
            ) : (
              gt`Nightly ${{ version: version.split("-nightly.")[1] ?? version }}`
            )}
          </span>
        </span>
        {!waiting && (
          <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground group-hover/update:text-primary motion-safe:transition-transform motion-safe:group-hover/update:translate-x-0.5 rtl:rotate-180" />
        )}
      </button>
      {status === "failed" ? (
        <p role="alert" className="mt-2 text-sm text-muted-foreground">
          <T>
            Could not start the update. Check that no other installation is running, then try again.
          </T>
        </p>
      ) : null}
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <div className="flex items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                <ArrowUpCircleIcon className="size-6" />
              </span>
              <AlertDialogTitle>
                <T>Restart to update</T>
              </AlertDialogTitle>
            </div>
            <AlertDialogDescription>
              {immediate
                ? gt`Save your work first. Restarting now may interrupt running agents. Installing Nightly ${{ version }} takes about 1–2 minutes.`
                : gt`Save your work first. R3 will install Nightly ${{ version }} and restart once all active agents finish. Installation takes about 1–2 minutes. This request expires after 24 hours.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" />}>
              <T>Cancel</T>
            </AlertDialogClose>
            <Button disabled={waiting} onClick={() => void restart()}>
              <ArrowUpCircleIcon />
              {immediate ? <T>Restart now</T> : <T>Restart to update</T>}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </div>
  );
}
