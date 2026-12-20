import {
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  FolderCheck,
  FolderOpen,
  HardDrive,
  RefreshCw,
  Trash2,
  X
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  disconnectLocalPackFolder,
  getLocalPackFolderStatus,
  isLocalPackFolderSupported,
  pickAndConnectLocalPackFolder,
  requestLocalPackFolderPermission,
  type LocalFolderStatus
} from "../../lib/localPackFolder.ts";
import {
  clearLocalFolderPackRecords,
  deleteInstalledTychoPack,
  downloadAndInstallTychoPack,
  enableStreamPackMode,
  fetchTychoPackManifest,
  formatPackBytes,
  getPlatePackBaseUrl,
  getStorageQuotaSummary,
  listInstalledTychoPacks,
  reconcileInstalledTychoPacks,
  registerLocalFolderPacks,
  TYCHO_PACK_DEFINITIONS,
  type InstalledPackRecord,
  type PackDownloadPhase,
  type StorageQuotaSummary,
  type TychoPackId,
  type TychoPackManifestEntry
} from "../../lib/platePackStore.ts";

export interface TelescopePacksSectionProps {
  readonly onInstalledChange?: (ids: readonly TychoPackId[]) => void;
  readonly onPacksChanged?: () => void;
}

const INITIAL_LOCAL_FOLDER: LocalFolderStatus = {
  supported: isLocalPackFolderSupported(),
  folderName: null,
  permission: "none",
  packs: []
};

export function TelescopePacksSection({ onInstalledChange, onPacksChanged }: TelescopePacksSectionProps) {
  const [open, setOpen] = useState(false);
  const [installed, setInstalled] = useState<readonly InstalledPackRecord[]>([]);
  const [manifestEntries, setManifestEntries] = useState<Readonly<Record<string, TychoPackManifestEntry>>>({});
  const [localFolder, setLocalFolder] = useState<LocalFolderStatus>(INITIAL_LOCAL_FOLDER);
  const [downloadingId, setDownloadingId] = useState<TychoPackId | null>(null);
  const [downloadPhase, setDownloadPhase] = useState<PackDownloadPhase>("downloading");
  const [progressPct, setProgressPct] = useState(0);
  const [quota, setQuota] = useState<StorageQuotaSummary | null>(null);
  const [streamOfferId, setStreamOfferId] = useState<TychoPackId | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const baseUrl = getPlatePackBaseUrl();

  const refreshInstalled = useCallback(() => {
    const records = listInstalledTychoPacks();
    setInstalled(records);
    onInstalledChange?.(records.map((r) => r.id));
  }, [onInstalledChange]);

  useEffect(() => {
    refreshInstalled();
    let active = true;
    void Promise.all([
      reconcileInstalledTychoPacks(),
      getLocalPackFolderStatus(TYCHO_PACK_DEFINITIONS)
    ]).then(([records, folderStatus]) => {
      if (!active) return;
      setInstalled(records);
      setLocalFolder(folderStatus);
      onInstalledChange?.(records.map((r) => r.id));
      void getStorageQuotaSummary().then((q) => {
        if (active) setQuota(q);
      });
    });
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [onInstalledChange, refreshInstalled]);

  useEffect(() => {
    if (!open || !baseUrl || Object.keys(manifestEntries).length > 0) return;
    let active = true;
    fetchTychoPackManifest(baseUrl)
      .then((manifest) => {
        if (!active) return;
        const next: Record<string, TychoPackManifestEntry> = {};
        for (const p of manifest.packs) next[p.id] = p;
        setManifestEntries(next);
        setErrorMsg(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setErrorMsg(err instanceof Error ? err.message : "Could not load pack manifest.");
      });
    return () => {
      active = false;
    };
  }, [baseUrl, manifestEntries, open]);

  const handleDownload = async (id: TychoPackId) => {
    const entry = manifestEntries[id];
    if (!entry) {
      setErrorMsg("Manifest entry missing — verify your pack host serves manifest.json.");
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setErrorMsg(null);
    setStreamOfferId(null);
    setDownloadingId(id);
    setDownloadPhase("downloading");
    setProgressPct(0);
    try {
      await downloadAndInstallTychoPack(
        entry,
        (got, total) => {
          setProgressPct(total > 0 ? Math.min(100, Math.round((got / total) * 100)) : 0);
        },
        controller.signal,
        (phase) => {
          setDownloadPhase(phase);
        }
      );
      refreshInstalled();
      onPacksChanged?.();
      void getStorageQuotaSummary().then(setQuota);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setErrorMsg("Download cancelled.");
      } else {
        const msg = err instanceof Error ? err.message : "Pack download failed.";
        setErrorMsg(msg);
        if (msg.toLowerCase().includes("quota")) {
          setStreamOfferId(id);
        }
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setDownloadingId(null);
      setDownloadPhase("downloading");
      setProgressPct(0);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const handleConnectFolder = async () => {
    setErrorMsg(null);
    setStreamOfferId(null);
    try {
      const status = await pickAndConnectLocalPackFolder(TYCHO_PACK_DEFINITIONS);
      setLocalFolder(status);
      registerLocalFolderPacks(status.packs);
      refreshInstalled();
      onPacksChanged?.();
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setErrorMsg(err instanceof Error ? err.message : "Could not connect local pack folder.");
    }
  };

  const handleGrantFolderAccess = async () => {
    setErrorMsg(null);
    try {
      const status = await requestLocalPackFolderPermission(TYCHO_PACK_DEFINITIONS);
      setLocalFolder(status);
      if (status.permission === "granted") {
        registerLocalFolderPacks(status.packs);
        refreshInstalled();
        onPacksChanged?.();
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Could not grant folder read permission.");
    }
  };

  const handleDisconnectFolder = async () => {
    setErrorMsg(null);
    await disconnectLocalPackFolder();
    clearLocalFolderPackRecords();
    setLocalFolder({ supported: isLocalPackFolderSupported(), folderName: null, permission: "none", packs: [] });
    refreshInstalled();
    onPacksChanged?.();
  };

  const handleDelete = async (id: TychoPackId) => {
    setErrorMsg(null);
    await deleteInstalledTychoPack(id);
    refreshInstalled();
    onPacksChanged?.();
    void getStorageQuotaSummary().then(setQuota);
  };

  return (
    <div className="rounded-xl bg-(--skyra-surface-hover)/25 p-3">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
        }}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 text-left"
      >
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-(--skyra-text-muted)">
          <HardDrive size={13} strokeWidth={1.5} aria-hidden="true" />
          Telescope Packs (0.14°–2°)
        </span>
        <span className="flex items-center gap-1.5 text-[10px] tabular-nums text-(--skyra-text-muted)">
          {installed.length > 0 ? `${String(installed.length)} installed` : "3 bundled"}
          {open ? <ChevronUp size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
        </span>
      </button>

      {open && (
        <div className="mt-2.5 flex flex-col gap-2 text-[11px]">
          <div className="grid grid-cols-3 gap-1 text-center text-[10px] tabular-nums">
            <div className="rounded-md bg-(--skyra-bg-canvas)/45 px-1.5 py-1">
              <div className="text-(--skyra-text-primary)">Wide 23k</div>
              <div className="text-(--skyra-text-muted)">3.4°–68°</div>
            </div>
            <div className="rounded-md bg-(--skyra-bg-canvas)/45 px-1.5 py-1">
              <div className="text-(--skyra-text-primary)">Mid 96k</div>
              <div className="text-(--skyra-text-muted)">1.3°–10°</div>
            </div>
            <div className="rounded-md bg-(--skyra-bg-canvas)/45 px-1.5 py-1">
              <div className="text-(--skyra-text-primary)">Deep 118k</div>
              <div className="text-(--skyra-text-muted)">0.2°–2.6°</div>
            </div>
          </div>

          {localFolder.supported && (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-(--skyra-bg-canvas)/45 px-2.5 py-1.5 text-[10px]">
              {localFolder.permission === "granted" ? (
                <>
                  <span className="flex min-w-0 items-center gap-1.5 text-emerald-300">
                    <FolderCheck size={12} strokeWidth={1.6} className="shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      Local: {localFolder.folderName} ({String(localFolder.packs.length)} packs · 0 MB quota)
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void handleDisconnectFolder();
                    }}
                    aria-label="Disconnect local pack folder"
                    className="shrink-0 rounded p-1 text-(--skyra-text-muted) transition-colors hover:bg-rose-500/20 hover:text-rose-200"
                  >
                    <X size={11} strokeWidth={1.7} aria-hidden="true" />
                  </button>
                </>
              ) : localFolder.permission === "prompt" ? (
                <>
                  <span className="truncate text-amber-200">
                    Local folder: {localFolder.folderName} (needs access)
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        void handleGrantFolderAccess();
                      }}
                      className="rounded bg-amber-500/20 px-2 py-0.5 font-medium text-amber-200 transition-colors hover:bg-amber-500/30"
                    >
                      Grant Access
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void handleDisconnectFolder();
                      }}
                      aria-label="Disconnect local pack folder"
                      className="rounded p-1 text-(--skyra-text-muted) transition-colors hover:bg-rose-500/20 hover:text-rose-200"
                    >
                      <X size={11} strokeWidth={1.7} aria-hidden="true" />
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <span className="truncate text-(--skyra-text-muted)">
                    {localFolder.permission === "denied"
                      ? "Folder access denied — pick again"
                      : "Read packs straight from disk (no browser quota)"}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void handleConnectFolder();
                    }}
                    data-tip="Select your folder containing plate_index_*.bin files (e.g. tools/data-pipeline/dist/tycho-packs)"
                    className="inline-flex shrink-0 items-center gap-1 rounded bg-(--skyra-accent)/15 px-2 py-0.5 font-medium text-(--skyra-accent) transition-colors hover:bg-(--skyra-accent)/25"
                  >
                    <FolderOpen size={11} strokeWidth={1.6} aria-hidden="true" />
                    Local Folder
                  </button>
                </>
              )}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            {TYCHO_PACK_DEFINITIONS.map((def) => {
              const rec = installed.find((r) => r.id === def.id);
              const entry = manifestEntries[def.id];
              const isDl = downloadingId === def.id;
              const isStale = Boolean(
                rec &&
                  rec.storage !== "local" &&
                  entry?.sha256 &&
                  rec.sha256 &&
                  rec.sha256.toLowerCase() !== entry.sha256.toLowerCase()
              );
              return (
                <div
                  key={def.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-(--skyra-bg-canvas)/40 px-2.5 py-1.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-(--skyra-text-primary)">
                      <span className="truncate">
                        {def.id === "gaia_03" ? `Gaia DR3 ${def.label}` : `Tycho-2 ${def.label}`}
                      </span>
                      <span className="shrink-0 text-[9.5px] tabular-nums text-(--skyra-text-muted)">
                        {def.fovRangeDeg}
                      </span>
                    </div>
                    <div className="text-[9.5px] tabular-nums text-(--skyra-text-muted)">
                      {rec
                        ? rec.storage === "local"
                          ? `Local disk · ${formatPackBytes(rec.byteSize)} (0 MB quota)`
                          : rec.storage === "stream"
                            ? `Live host stream · ${formatPackBytes(rec.byteSize)} (0 MB disk)`
                            : `Cached in ${rec.storage.toUpperCase()} · ${formatPackBytes(rec.byteSize)}`
                        : `mag ≤ ${def.magLimit.toFixed(1)} · ${entry ? formatPackBytes(entry.byteSize) : def.approxSizeLabel}`}
                    </div>
                  </div>
                  {isDl ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <span className="rounded bg-(--skyra-accent)/15 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-(--skyra-accent)">
                        {downloadPhase === "saving"
                          ? "Saving..."
                          : downloadPhase === "verifying"
                            ? "Verifying..."
                            : `${String(progressPct)}%`}
                      </span>
                      <button
                        type="button"
                        onClick={handleCancel}
                        aria-label={`Cancel ${def.label} download`}
                        className="rounded p-1 text-(--skyra-text-muted) transition-colors hover:bg-rose-500/20 hover:text-rose-200"
                      >
                        <X size={11} strokeWidth={1.7} aria-hidden="true" />
                      </button>
                    </div>
                  ) : rec ? (
                    <div className="flex shrink-0 items-center gap-1">
                      {isStale ? (
                        <button
                          type="button"
                          disabled={!baseUrl || !entry}
                          onClick={() => {
                            void handleDownload(def.id);
                          }}
                          data-tip="A newer pack version is available on the pack host"
                          className="inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9.5px] font-medium text-amber-200 transition-colors hover:bg-amber-500/30 disabled:opacity-45"
                        >
                          <RefreshCw size={10} strokeWidth={1.7} aria-hidden="true" />
                          Update
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] text-emerald-300">
                          <Check size={10} strokeWidth={1.8} aria-hidden="true" />
                          Ready
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          void handleDelete(def.id);
                        }}
                        aria-label={
                          rec.storage === "local"
                            ? `Unlink ${def.label} local pack`
                            : `Delete ${def.label} ${def.id === "gaia_03" ? "Gaia DR3" : "Tycho-2"} pack`
                        }
                        className="rounded p-1 text-(--skyra-text-muted) transition-colors hover:bg-rose-500/20 hover:text-rose-200"
                      >
                        <Trash2 size={11} strokeWidth={1.6} aria-hidden="true" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={!baseUrl || !entry}
                      onClick={() => {
                        void handleDownload(def.id);
                      }}
                      data-tip={
                        baseUrl
                          ? `Download ${def.label} SKQI pack to OPFS/IndexedDB`
                          : "Connect a local pack folder or configure VITE_PLATE_PACK_BASE_URL"
                      }
                      className="inline-flex shrink-0 items-center gap-1 rounded bg-(--skyra-accent)/15 px-2 py-0.5 text-[10px] font-medium tabular-nums text-(--skyra-accent) transition-colors hover:bg-(--skyra-accent)/25 disabled:opacity-45"
                    >
                      <Download size={10} strokeWidth={1.7} aria-hidden="true" />
                      Download
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {!baseUrl && (
            <p className="text-[10px] leading-relaxed text-(--skyra-text-muted)">
              Self-hosted packs optional: run{" "}
              <code className="rounded bg-(--skyra-bg-canvas)/60 px-1 py-0.5 text-[9.5px] text-(--skyra-text-secondary)">
                build:tycho-pack -- --fetch-cds
              </code>
              , run{" "}
              <code className="rounded bg-(--skyra-bg-canvas)/60 px-1 py-0.5 text-[9.5px] text-(--skyra-text-secondary)">
                prepare:cf-pages
              </code>
              , upload chunks to Cloudflare Pages / Releases, and set{" "}
              <code className="rounded bg-(--skyra-bg-canvas)/60 px-1 py-0.5 text-[9.5px] text-(--skyra-text-secondary)">
                VITE_PLATE_PACK_BASE_URL
              </code>
              .
            </p>
          )}
          {quota && (
            <p className="text-[9.5px] tabular-nums text-(--skyra-text-muted)">
              Browser storage: {formatPackBytes(quota.usageBytes)} used / {formatPackBytes(quota.quotaBytes)} quota ({formatPackBytes(quota.freeBytes)} free)
              {quota.detailsLabel ? ` · ${quota.detailsLabel}` : ""}
            </p>
          )}
          {streamOfferId && manifestEntries[streamOfferId] && (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-(--skyra-accent)/10 px-2.5 py-1.5 text-[10px]">
              <span className="text-(--skyra-text-secondary)">
                Bypass Chrome quota and load full pack straight into Worker RAM from your local pack host.
              </span>
              <button
                type="button"
                onClick={() => {
                  const entry = manifestEntries[streamOfferId];
                  if (!entry) return;
                  enableStreamPackMode(entry);
                  setStreamOfferId(null);
                  setErrorMsg(null);
                  refreshInstalled();
                  onPacksChanged?.();
                }}
                className="shrink-0 rounded bg-(--skyra-accent)/25 px-2 py-1 text-[10px] font-medium text-(--skyra-accent) transition-colors hover:bg-(--skyra-accent)/35"
              >
                Use Live Host
              </button>
            </div>
          )}
          {errorMsg && (
            <p className="text-[10px] text-(--skyra-danger-text)">{errorMsg}</p>
          )}
        </div>
      )}
    </div>
  );
}
