/*
 * Copyright (c) 2025-2026, s0up and the autobrr contributors.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowDown, ArrowUp, LogOut, PlugZap, Shapes, Share2, Trash2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { CrossSeedDeleteNotice, useCrossSeedDeleteCheck } from "@/components/cross-seed/RouteProtectionConfirm"
import { DeleteHistoryCheckbox } from "@/components/instances/DeleteHistoryCheckbox"
import { InstanceErrorDisplay } from "@/components/instances/InstanceErrorDisplay"
import { InstanceMarkIcon } from "@/components/instances/marks/InstanceMarkIcon"
import { RemoteAccessIndicator } from "@/components/instances/RemoteAccessIndicator"
import { ConfirmDialog } from "@/components/kit/ConfirmDialog"
import { Editor } from "@/components/kit/Editor"
import { ResourceList, type ResourceAction, type ResourceRow } from "@/components/kit/ResourceList"
import { usePendingIds } from "@/components/kit/use-pending-ids"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useAuth } from "@/hooks/useAuth"
import { instanceStatusKey, useInstances } from "@/hooks/useInstances"
import { api } from "@/lib/api"
import { useClientSettingsSettled } from "@/lib/client-settings"
import { formatErrorMessage } from "@/lib/format-error-message"
import { useIncognitoMode } from "@/lib/incognito"
import type { InstanceResponse, ShareTargetUser } from "@/types"

interface InstanceListProps {
  instances: readonly InstanceResponse[]
  onEdit: (instance: InstanceResponse) => void
  onChangeIcon: (instance: InstanceResponse) => void
  onAdd: () => void
}

const hasInstanceErrors = (instance: InstanceResponse) =>
  instance.hasDecryptionError || (!instance.connected && (instance.recentErrors?.length ?? 0) > 0)

const errorText = (error: unknown, fallback: string) => error instanceof Error ? formatErrorMessage(error.message) : fallback

export function InstanceList({ instances, onEdit, onChangeIcon, onAdd }: InstanceListProps) {
  const { t } = useTranslation("instances")
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const { testConnection, setInstanceStatus, reorderInstances, isReordering } = useInstances()
  const toggling = usePendingIds(instanceStatusKey)
  const [incognito] = useIncognitoMode()
  const marksSettled = useClientSettingsSettled()
  const [testing, setTesting] = useState<ReadonlySet<number>>(() => new Set())
  const [removal, setRemoval] = useState<{ instance: InstanceResponse; open: boolean; session: number } | null>(null)
  const [sharing, setSharing] = useState<{ instance: InstanceResponse; open: boolean; session: number } | null>(null)

  const leaveShareMutation = useMutation({
    mutationFn: ({ instanceId, userId }: { instanceId: number; userId: number }) => api.unshareInstance(instanceId, userId),
    onSuccess: (_data, { instanceId }) => {
      void queryClient.invalidateQueries({ queryKey: ["instance-shares", instanceId] })
      void queryClient.invalidateQueries({ queryKey: ["instances"] })
      toast.success(t("sharing.left"))
    },
    onError: (error) => toast.error(errorText(error, t("sharing.remove"))),
  })

  const test = async (instance: InstanceResponse) => {
    setTesting((prev) => new Set(prev).add(instance.id))
    try {
      const result = await testConnection(instance.id)
      if (result.connected) {
        toast.success(t("card.toast.testSuccessTitle"), { description: result.message || t("card.toast.testSuccessDescription") })
      } else {
        toast.error(t("card.toast.testFailedTitle"), {
          description: result.message ? formatErrorMessage(result.message) : t("card.toast.testFailedDescription"),
        })
      }
    } catch (error) {
      toast.error(t("card.toast.testFailedTitle"), { description: errorText(error, t("card.toast.connectionFailed")) })
    } finally {
      setTesting((prev) => {
        const next = new Set(prev)
        next.delete(instance.id)
        return next
      })
    }
  }

  const setActive = (instance: InstanceResponse, isActive: boolean) => {
    setInstanceStatus({ id: instance.id, isActive }, {
      onSuccess: () => {
        toast.success(isActive ? t("card.toast.instanceEnabledTitle") : t("card.toast.instanceDisabledTitle"), {
          description: isActive ? t("card.toast.instanceEnabledDescription") : t("card.toast.instanceDisabledDescription"),
        })
      },
      onError: (error) => {
        toast.error(t("card.toast.statusUpdateFailedTitle"), { description: errorText(error, t("card.toast.statusUpdateFailedDescription")) })
      },
    })
  }

  const move = (index: number, direction: -1 | 1) => {
    const orderedIds = instances.map((instance) => instance.id)
    const [moved] = orderedIds.splice(index, 1)
    orderedIds.splice(index + direction, 0, moved)
    reorderInstances(orderedIds, {
      onError: (error) => toast.error(t("list.reorderFailed"), { description: error instanceof Error ? error.message : undefined }),
    })
  }

  const row = (instance: InstanceResponse): ResourceRow => {
    const index = instances.indexOf(instance)
    const canManageInstance = user?.role === "admin" || user?.id === instance.ownerId
    const canReorder = user?.role === "admin"
    const moves: ResourceAction[] = canReorder ? [
      ...(index > 0 ? [{ label: t("card.tooltips.moveUp"), icon: ArrowUp, disabled: isReordering, onSelect: () => move(index, -1) }] : []),
      ...(index < instances.length - 1 ? [{ label: t("card.tooltips.moveDown"), icon: ArrowDown, disabled: isReordering, onSelect: () => move(index, 1) }] : []),
    ] : []

    const currentUserId = user?.id
    return {
      title: instance.name,
      icon: <InstanceMarkIcon instanceId={instance.id} clientType={instance.clientType} problem={instance.isActive && !instance.connected} />,
      status: !instance.isActive
        ? { tone: "off", label: t("card.status.disabled") }
        : instance.connected ? { tone: "ok", label: t("card.status.connected") } : { tone: "error", label: t("card.status.disconnected") },
      meta: [
        ...(instance.shared ? [<Badge key="shared" variant="outline">{t("sharing.badge")}</Badge>] : []),
        ...(instance.clientType === "transmission" ? [<Badge key="client-type" variant="secondary">{t("form.clientType.transmission")}</Badge>] : []),
        <span key="host" className={incognito ? "select-none blur-sm" : undefined}>{instance.host}</span>,
        <RemoteAccessIndicator key="access" instance={instance} variant="fact" />,
        ...(instance.tlsSkipVerify ? [t("list.tlsSkipped")] : []),
      ],
      enabled: canManageInstance
        ? {
          checked: instance.isActive,
          onCheckedChange: (isActive) => setActive(instance, isActive),
          disabled: toggling.has(instance.id),
        }
        : undefined,
      onOpen: canManageInstance ? () => onEdit(instance) : undefined,
      actions: [
        {
          label: t("card.actions.testConnection"),
          icon: PlugZap,
          disabled: !instance.isActive,
          pending: testing.has(instance.id),
          onSelect: () => void test(instance),
        },
        ...(canManageInstance ? [{
          label: t("card.actions.delete"),
          icon: Trash2,
          destructive: true,
          onSelect: () => setRemoval((prev) => ({ instance, open: true, session: (prev?.session ?? 0) + 1 })),
        }] : []),
        ...(canManageInstance ? [{
          label: t("sharing.manage"),
          icon: Share2,
          onSelect: () => setSharing((prev) => ({ instance, open: true, session: (prev?.session ?? 0) + 1 })),
        }] : []),
        ...(instance.shared && currentUserId ? [{
          label: t("sharing.leave"),
          icon: LogOut,
          disabled: leaveShareMutation.isPending,
          onSelect: () => leaveShareMutation.mutate({ instanceId: instance.id, userId: currentUserId }),
        }] : []),
        { label: t("card.actions.changeIcon"), icon: Shapes, disabled: !marksSettled, onSelect: () => onChangeIcon(instance) },
        ...moves,
      ],
      detail: hasInstanceErrors(instance) ? <InstanceErrorDisplay instance={instance} onEdit={() => onEdit(instance)} showEditButton={canManageInstance} /> : undefined,
    }
  }

  return (
    <>
      <ResourceList
        label={t("list.label")}
        items={instances}
        itemKey={(instance) => instance.id}
        row={row}
        empty={{ title: t("list.emptyTitle"), description: t("list.emptyDescription"), onAdd }}
      />
      {removal && (
        <DeleteInstanceDialog
          key={removal.session}
          instance={removal.instance}
          open={removal.open}
          onOpenChange={(open) => setRemoval((prev) => prev && { ...prev, open })}
        />
      )}
      {sharing && (
        <InstanceSharingDialog
          key={sharing.session}
          instance={sharing.instance}
          open={sharing.open}
          onOpenChange={(open) => setSharing((prev) => prev && { ...prev, open })}
        />
      )}
    </>
  )
}

interface InstanceSharingDialogProps {
  instance: InstanceResponse
  open: boolean
  onOpenChange: (open: boolean) => void
}

function InstanceSharingDialog({ instance, open, onOpenChange }: InstanceSharingDialogProps) {
  const { t } = useTranslation("instances")
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [shareUserId, setShareUserId] = useState("")

  const usersQuery = useQuery({
    queryKey: ["share-target-users"],
    queryFn: () => api.listShareTargetUsers(),
    enabled: open,
  })
  const sharesQuery = useQuery({
    queryKey: ["instance-shares", instance.id],
    queryFn: () => api.listInstanceShares(instance.id),
    enabled: open,
  })
  const shareMutation = useMutation({
    mutationFn: (userId: number) => api.shareInstance(instance.id, userId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["instance-shares", instance.id] })
      setShareUserId("")
      toast.success(t("sharing.share"))
    },
    onError: (error) => toast.error(errorText(error, t("sharing.share"))),
  })
  const unshareMutation = useMutation({
    mutationFn: (userId: number) => api.unshareInstance(instance.id, userId),
    onSuccess: (_data, userId) => {
      void queryClient.invalidateQueries({ queryKey: ["instance-shares", instance.id] })
      if (userId === user?.id) {
        void queryClient.invalidateQueries({ queryKey: ["instances"] })
        toast.success(t("sharing.left"))
      }
    },
    onError: (error) => toast.error(errorText(error, t("sharing.remove"))),
  })

  const sharedUsers = sharesQuery.data ?? []
  const availableUsers = (usersQuery.data ?? []).filter(
    (account: ShareTargetUser) => account.id !== instance.ownerId && !sharedUsers.includes(account.id)
  )

  return (
    <Editor
      open={open}
      onOpenChange={onOpenChange}
      title={t("sharing.title")}
      description={t("sharing.description")}
    >
      <div className="space-y-4">
        <Select
          value={shareUserId}
          onValueChange={(value) => {
            setShareUserId(value)
            shareMutation.mutate(Number(value))
          }}
          disabled={shareMutation.isPending || usersQuery.isLoading}
        >
          <SelectTrigger aria-label={t("sharing.selectUser")}>
            <SelectValue placeholder={t("sharing.selectUser")} />
          </SelectTrigger>
          <SelectContent>
            {availableUsers.map((account) => (
              <SelectItem key={account.id} value={String(account.id)}>
                {account.username}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="space-y-2">
          <p className="text-sm font-medium">{t("sharing.sharedWith")}</p>
          {sharedUsers.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("sharing.empty")}</p>
          ) : (
            <div className="divide-y rounded-md border">
              {sharedUsers.map((userId) => {
                const account = usersQuery.data?.find((candidate) => candidate.id === userId)
                return (
                  <div key={userId} className="flex items-center justify-between gap-3 p-2 text-sm">
                    <span>{account?.username ?? userId}</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => unshareMutation.mutate(userId)}
                      disabled={unshareMutation.isPending}
                    >
                      {t("sharing.remove")}
                    </Button>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </Editor>
  )
}

interface DeleteInstanceDialogProps {
  instance: InstanceResponse
  open: boolean
  onOpenChange: (open: boolean) => void
}

function DeleteInstanceDialog({ instance, open, onOpenChange }: DeleteInstanceDialogProps) {
  const { t } = useTranslation("instances")
  const { deleteInstance, isDeleting } = useInstances()
  const [deleteHistory, setDeleteHistory] = useState(false)
  const check = useCrossSeedDeleteCheck(instance.id, open)

  const confirm = () => new Promise<void>((resolve, reject) => {
    deleteInstance({ id: instance.id, name: instance.name, deleteHistory }, {
      onSuccess: () => {
        toast.success(t("card.toast.instanceDeletedTitle"), { description: t("card.toast.instanceDeletedDescription", { name: instance.name }) })
        resolve()
      },
      onError: (error) => {
        toast.error(t("card.toast.deleteFailedTitle"), { description: errorText(error, t("card.toast.deleteFailedDescription")) })
        reject(error)
      },
    })
  })

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("card.deleteDialog.title")}
      description={t("card.deleteDialog.description", { name: instance.name })}
      confirmLabel={t("card.deleteDialog.confirm")}
      confirmDisabled={check.pending}
      onConfirm={confirm}
    >
      <CrossSeedDeleteNotice check={check} />
      <DeleteHistoryCheckbox checked={deleteHistory} onCheckedChange={setDeleteHistory} disabled={isDeleting} />
    </ConfirmDialog>
  )
}
