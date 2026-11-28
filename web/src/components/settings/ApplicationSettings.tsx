/*
 * Copyright (c) 2025-2026, s0up and the autobrr contributors.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import { useMutation, useQuery } from "@tanstack/react-query"
import { RefreshCw, Upload } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { ConfirmDialog } from "@/components/kit/ConfirmDialog"
import { Facts } from "@/components/kit/Facts"
import { Section } from "@/components/kit/Section"
import { InstallUpdateButton } from "@/components/settings/InstallUpdateButton"
import { RestartButton } from "@/components/settings/RestartButton"
import { RestartOverlay } from "@/components/settings/RestartOverlay"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { useAuth } from "@/hooks/useAuth"
import { useDateTimeFormatters } from "@/hooks/useDateTimeFormatters"
import { useSelfUpdate } from "@/hooks/useSelfUpdate"
import { APIError, api } from "@/lib/api"
import { formatRelativeTime } from "@/lib/dateTimeUtils"
import { cn, formatBytes, formatDuration } from "@/lib/utils"
import type { User } from "@/types"

function getApiErrorMessage(error: unknown, fallback: string) {
  if (error instanceof APIError && error.message) {
    return error.message
  }

  if (error instanceof Error && error.message) {
    return error.message
  }

  return fallback
}

function ManualUpdatePanel() {
  const { t } = useTranslation("settings")
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<{ loaded: number; total: number; speed: number } | null>(null)
  const uploadMutation = useMutation({
    mutationFn: (binary: File) => api.uploadApplicationUpdate(binary, setUploadProgress),
    onSuccess: () => {
      toast.success(t("application.manualUpdate.toasts.success"))
      window.setTimeout(() => window.location.reload(), 3000)
    },
    onError: (error) => {
      setUploadProgress(null)
      toast.error(getApiErrorMessage(error, t("application.manualUpdate.toasts.failed")))
    },
  })

  return (
    <Section
      title={t("application.manualUpdate.title")}
      description={t("application.manualUpdate.description")}
    >
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <Input
            type="file"
            onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)}
            disabled={uploadMutation.isPending}
          />
          <Button
            type="button"
            className="shrink-0"
            disabled={!selectedFile || uploadMutation.isPending}
            onClick={() => setConfirmOpen(true)}
          >
            <Upload />
            {uploadMutation.isPending ? t("application.manualUpdate.installing") : t("application.manualUpdate.install")}
          </Button>
        </div>

        {selectedFile && (
          <p className="truncate text-sm text-muted-foreground">
            {t("application.manualUpdate.selectedFile", { name: selectedFile.name, size: formatBytes(selectedFile.size) })}
          </p>
        )}

        <p className="text-sm text-muted-foreground">
          {t("application.manualUpdate.warning")}
        </p>

        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title={t("application.manualUpdate.confirm.title")}
          description={t("application.manualUpdate.confirm.description", { name: selectedFile?.name ?? "" })}
          cancelLabel={t("application.manualUpdate.confirm.cancel")}
          confirmLabel={uploadMutation.isPending ? t("application.manualUpdate.installing") : t("application.manualUpdate.confirm.confirm")}
          confirmDisabled={!selectedFile || uploadMutation.isPending}
          reversible
          onConfirm={async () => {
            if (!selectedFile) return
            setUploadProgress({ loaded: 0, total: selectedFile.size, speed: 0 })
            await uploadMutation.mutateAsync(selectedFile)
          }}
        >
          {uploadMutation.isPending && uploadProgress && (
            <div className="space-y-2 px-1 pb-1" aria-live="polite">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{Math.round((uploadProgress.loaded / Math.max(uploadProgress.total, 1)) * 100)}%</span>
                <span>{formatBytes(uploadProgress.speed)}/s</span>
              </div>
              <Progress value={(uploadProgress.loaded / Math.max(uploadProgress.total, 1)) * 100} />
              <p className="text-xs text-muted-foreground">
                {formatBytes(uploadProgress.loaded)} / {formatBytes(uploadProgress.total)}
              </p>
            </div>
          )}
        </ConfirmDialog>
      </div>
    </Section>
  )
}

function isDevVersion(version?: string): boolean {
  const value = version?.trim().toLowerCase() || ""
  return value === "0.0.0-dev" || value.includes("dev") || value === "main"
}

function formatSessionAuth(user: User | undefined): string {
  if (!user) return "—"
  const method = user.auth_method?.trim() || "builtin"
  const username = user.username?.trim()
  return username ? `${method} (${username})` : method
}

export function ApplicationInfoPanel({ openUpdate, onUpdateOpened }: { openUpdate: boolean; onUpdateOpened: () => void }) {
  const { t } = useTranslation("settings")
  const { formatISOTimestamp, formatTimestamp } = useDateTimeFormatters()
  const { user } = useAuth()
  const canManageUpdates = user?.role === "admin" || user?.permissions?.includes("manage_updates") === true
  const appInfoQuery = useQuery({
    queryKey: ["application-info"],
    queryFn: () => api.getApplicationInfo(),
    staleTime: 30 * 1000,
  })
  const currentUserQuery = useQuery({
    queryKey: ["auth-me", "application-tab"],
    queryFn: () => api.checkAuth(),
    staleTime: 60 * 1000,
  })
  const latestVersionQuery = useQuery({
    queryKey: ["latest-version"],
    queryFn: () => api.getLatestVersion(),
    staleTime: 5 * 60 * 1000,
  })

  const selfUpdate = useSelfUpdate()
  const { setConfirmOpen } = selfUpdate

  useEffect(() => {
    if (canManageUpdates && openUpdate && latestVersionQuery.data) {
      setConfirmOpen(true)
      onUpdateOpened()
    }
  }, [canManageUpdates, openUpdate, latestVersionQuery.data, setConfirmOpen, onUpdateOpened])

  const info = appInfoQuery.data
  const latest = latestVersionQuery.data
  const refreshing = appInfoQuery.isFetching || latestVersionQuery.isFetching || currentUserQuery.isFetching
  const refresh = () => {
    void appInfoQuery.refetch()
    void latestVersionQuery.refetch()
    void currentUserQuery.refetch()
  }

  const installButton = (className: string) => canManageUpdates && latest && (
    <InstallUpdateButton selfUpdate={selfUpdate} release={latest} className={className} />
  )

  const updateStatus = (): { label: string; detail?: string } => {
    if (!info?.checkForUpdates) {
      return { label: t("application.build.statuses.disabled"), detail: t("application.build.statuses.disabledDetail") }
    }
    if (isDevVersion(info.version)) {
      return { label: t("application.build.statuses.devBuild") }
    }
    if (latestVersionQuery.isLoading || latestVersionQuery.isFetching) {
      return { label: t("application.build.statuses.checking"), detail: t("application.build.statuses.checkingDetail") }
    }
    if (latest) {
      return { label: t("application.build.statuses.updateAvailable"), detail: latest.tag_name }
    }
    return { label: t("application.build.statuses.upToDate"), detail: t("application.build.statuses.upToDateDetail") }
  }

  const buildFacts = () => {
    if (!info) return []
    const status = updateStatus()
    const checked = latestVersionQuery.dataUpdatedAt > 0
      ? t("application.build.statuses.lastChecked", { date: formatTimestamp(latestVersionQuery.dataUpdatedAt / 1000) })
      : t("application.build.statuses.notCheckedYet")
    const buildDate = info.buildDate?.trim()
    return [
      { label: t("application.build.version"), value: info.version || "—", mono: true, copy: info.version },
      { label: t("application.build.commit"), value: info.commitShort || info.commit || "—", mono: true, copy: info.commit },
      {
        label: t("application.build.buildDate"),
        value: buildDate ? formatISOTimestamp(buildDate) : "—",
        hint: buildDate && formatRelativeTime(buildDate),
      },
      {
        label: t("application.build.updateStatus"),
        value: status.label,
        hint: (
          <>
            {status.detail && <span className="max-sm:block">{status.detail}<span aria-hidden="true" className="max-sm:hidden"> · </span></span>}
            {checked}
          </>
        ),
        action: installButton("shrink-0 max-sm:h-10 sm:-my-1.5"),
      },
    ]
  }

  return (
    <>
      <Section
        title={t("application.build.title")}
        description={t("application.build.description")}
        queries={[appInfoQuery]}
        actions={appInfoQuery.isLoadingError ? installButton("") : (
          <>
            {canManageUpdates && <RestartButton />}
            <Button variant="outline" size="sm" disabled={refreshing} onClick={refresh}>
              <RefreshCw className={cn(refreshing && "animate-spin")} />
              {t("application.build.refresh")}
            </Button>
          </>
        )}
      >
        <Facts items={buildFacts()} />
      </Section>

      {info && (
        <>
          {info.goOS === "linux" && canManageUpdates && <ManualUpdatePanel />}
          <Section title={t("application.runtime.title")} description={t("application.runtime.description")}>
            <Facts
              items={[
                {
                  label: t("application.runtime.uptime"),
                  value: <LiveUptime seconds={info.uptimeSeconds} since={appInfoQuery.dataUpdatedAt} />,
                },
                { label: t("application.runtime.runtime"), value: `${info.goVersion} · ${info.goOS}/${info.goArch}`, mono: true },
                { label: t("application.runtime.bindAddress"), value: `${info.host}:${info.port}${info.baseUrl}`, mono: true },
              ]}
            />
          </Section>

          <Section title={t("application.auth.title")} description={t("application.auth.description")} queries={[currentUserQuery]}>
            <Facts
              items={[
                { label: t("application.auth.currentSessionAuth"), value: formatSessionAuth(currentUserQuery.data), mono: true },
                { label: t("application.auth.oidcEnabled"), value: info.oidcEnabled ? t("application.auth.yes") : t("application.auth.no") },
                { label: t("application.auth.builtInLoginEnabled"), value: info.builtInLoginEnabled ? t("application.auth.yes") : t("application.auth.no") },
                { label: t("application.auth.oidcIssuerHost"), value: info.oidcIssuerHost || "—", mono: true },
              ]}
            />
          </Section>

          <Section title={t("application.storage.title")} description={t("application.storage.description")}>
            <Facts
              items={[
                {
                  label: t("application.storage.database"),
                  value: info.database.target ? `${info.database.engine} (${info.database.target})` : info.database.engine,
                  mono: true,
                  copy: info.database.target,
                },
                { label: t("application.storage.configDir"), value: info.configDir || "—", mono: true, copy: info.configDir },
                { label: t("application.storage.dataDir"), value: info.dataDir || "—", mono: true, copy: info.dataDir },
              ]}
            />
          </Section>
        </>
      )}

      <RestartOverlay state={selfUpdate.overlay} update={selfUpdate.update} />
    </>
  )
}

function LiveUptime({ seconds, since }: { seconds: number; since: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const elapsed = Math.max(0, Math.floor((now - since) / 1000))
  return <span className="tabular-nums">{formatDuration(Math.max(0, seconds) + elapsed)}</span>
}
