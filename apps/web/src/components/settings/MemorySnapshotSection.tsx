import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthDiagnosticsReadScope,
  AuthEnvironmentMaintainScope,
  type DesktopHeapSnapshotOutcome,
  type EnvironmentId,
} from "@t3tools/contracts";
import { AlertTriangleIcon, FolderOpenIcon } from "lucide-react";
import { useState } from "react";
import { T, useGT, useMessages } from "gt-react";

import { ensureLocalApi } from "../../localApi";
import { serverEnvironment } from "../../state/server";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { SettingsSection } from "./settingsLayout";

type SnapshotRow = {
  readonly label: string;
  readonly outcome: DesktopHeapSnapshotOutcome;
};

function desktopBridgeSnapshots() {
  const bridge = typeof window === "undefined" ? undefined : window.desktopBridge;
  const write = bridge?.writeHeapSnapshots;
  const reveal = bridge?.revealHeapSnapshot;
  return write && reveal ? { write, reveal } : null;
}

export function MemorySnapshotSection({
  environmentId,
  onOpenServerLogsFolder,
}: {
  environmentId: EnvironmentId | null;
  /** Opens the server's logs folder, for snapshots this device cannot reveal itself. */
  onOpenServerLogsFolder: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const canMaintain = useEnvironmentScope(environmentId, AuthEnvironmentMaintainScope);
  const canReadDiagnostics = useEnvironmentScope(environmentId, AuthDiagnosticsReadScope);
  const canSnapshotServer = environmentId !== null && canMaintain && canReadDiagnostics;
  const desktop = desktopBridgeSnapshots();
  const writeServerSnapshot = useAtomCommand(serverEnvironment.writeHeapSnapshot, {
    reportFailure: false,
  });
  const [isSaving, setIsSaving] = useState(false);
  const [rows, setRows] = useState<ReadonlyArray<SnapshotRow>>([]);

  if (!canSnapshotServer && desktop === null) return null;

  const confirmMessage = !canSnapshotServer
    ? gt`Save memory snapshots of the desktop app and this window? Each process freezes for a few seconds while it writes and briefly needs about as much free memory as it already uses. The files can contain secrets such as access tokens.`
    : desktop === null
      ? gt`Save a memory snapshot of the server? It freezes for a few seconds while it writes and briefly needs about as much free memory as it already uses. The file can contain secrets such as access tokens.`
      : gt`Save memory snapshots of the server, the desktop app and this window? Each process freezes for a few seconds while it writes and briefly needs about as much free memory as it already uses. The files can contain secrets such as access tokens.`;

  const save = async () => {
    if (isSaving) return;
    if (!(await ensureLocalApi().dialogs.confirm(confirmMessage, { initialFocus: "confirm" }))) {
      return;
    }
    setIsSaving(true);
    const next: Array<SnapshotRow> = [];
    try {
      if (
        environmentId !== null &&
        canSnapshotServer &&
        readEnvironmentScope(environmentId, AuthEnvironmentMaintainScope) &&
        readEnvironmentScope(environmentId, AuthDiagnosticsReadScope)
      ) {
        const result = await writeServerSnapshot({ environmentId, input: {} });
        if (result._tag === "Success") {
          next.push({ label: gt`Server`, outcome: { status: "written", path: result.value.path } });
        } else if (!isAtomCommandInterrupted(result)) {
          const error = squashAtomCommandFailure(result);
          // The server's message already says when a partial file may remain.
          next.push({
            label: gt`Server`,
            outcome: {
              status: "failed",
              path: "",
              message:
                error instanceof Error
                  ? (thrownErrorMessage(error, m) ?? error.message)
                  : gt`Could not save the server snapshot.`,
              partialFileRemoved: true,
            },
          });
        }
      }
      if (desktop !== null) {
        try {
          const { main, renderer } = await desktop.write();
          next.push({ label: gt`Desktop app`, outcome: main });
          next.push({ label: gt`This window`, outcome: renderer });
        } catch (error) {
          next.push({
            label: gt`Desktop app`,
            outcome: {
              status: "failed",
              path: "",
              message:
                error instanceof Error ? error.message : gt`Could not save the desktop snapshots.`,
              partialFileRemoved: true,
            },
          });
        }
      }
    } finally {
      setRows(next);
      setIsSaving(false);
    }
  };

  const written = rows.flatMap((row) =>
    row.outcome.status === "written" ? [row.outcome.path] : [],
  );
  const showInFolder = async () => {
    for (const path of written) {
      if (desktop !== null && (await desktop.reveal(path).catch(() => false))) return;
    }
    onOpenServerLogsFolder();
  };

  return (
    <SettingsSection
      title={gt`Memory Snapshots`}
      headerAction={
        <div className="flex items-center gap-1.5">
          {written.length > 0 ? (
            <Button size="xs" variant="outline" onClick={() => void showInFolder()}>
              <FolderOpenIcon />
              <T>Show in folder</T>
            </Button>
          ) : null}
          <Button size="xs" variant="outline" disabled={isSaving} onClick={() => void save()}>
            {isSaving ? <T>Saving snapshot…</T> : <T>Save memory snapshot</T>}
          </Button>
        </div>
      }
    >
      <div className="space-y-2 px-4 py-3 text-xs text-muted-foreground sm:px-5">
        <p>
          <T>
            A memory snapshot records what a process holds in memory, to find out why it uses so
            much. Each process freezes for a few seconds while it writes and briefly needs about as
            much free memory as it already uses. Snapshots go to the logs folder.
          </T>
        </p>
        <p className="flex items-start gap-2 text-warning-foreground">
          <AlertTriangleIcon className="size-3.5 h-lh shrink-0" />
          <T>
            Snapshots can contain secrets such as access tokens and message text. Share them only
            with people you would trust with your account.
          </T>
        </p>
      </div>
      {rows.length > 0 ? (
        <ul className="space-y-2 border-t border-border/60 px-4 py-3 text-xs sm:px-5">
          {rows.map((row) => (
            <li key={row.label} className="min-w-0">
              <div className="font-medium text-foreground">{row.label}</div>
              {row.outcome.status === "written" ? (
                <div className="break-all font-mono text-muted-foreground">{row.outcome.path}</div>
              ) : (
                <div className="flex items-start gap-2 text-destructive">
                  <AlertTriangleIcon className="size-3.5 h-lh shrink-0" />
                  <span className="break-all">
                    {row.outcome.message}
                    {!row.outcome.partialFileRemoved && row.outcome.path !== ""
                      ? ` ${gt`A partial file may remain at ${{ path: row.outcome.path }}.`}`
                      : null}
                  </span>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </SettingsSection>
  );
}
