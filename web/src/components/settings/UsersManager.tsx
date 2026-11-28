/*
 * Copyright (c) 2025-2026, s0up and the autobrr contributors.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import { ShareInstancesDialog } from "@/components/instances/ShareInstancesDialog"
import { ConfirmDialog } from "@/components/kit/ConfirmDialog"
import { Editor } from "@/components/kit/Editor"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useAuth } from "@/hooks/useAuth"
import { api } from "@/lib/api"
import type { ManagedUser, UserPermission } from "@/types"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ShieldCheck, Share2, Trash2, UserPlus } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

const parseUserRole = (value: string): ManagedUser["role"] => value === "admin" ? "admin" : "user"

const permissionKeys: { value: UserPermission; label: string }[] = [
  { value: "manage_global_settings", label: "users.permissions.manageGlobalSettings" },
  { value: "manage_external_programs", label: "users.permissions.manageExternalPrograms" },
  { value: "execute_external_programs", label: "users.permissions.executeExternalPrograms" },
  { value: "manage_notifications", label: "users.permissions.manageNotifications" },
  { value: "manage_arr", label: "users.permissions.manageArr" },
  { value: "manage_tracker_customizations", label: "users.permissions.manageTrackerCustomizations" },
  { value: "manage_logs", label: "users.permissions.manageLogs" },
  { value: "manage_updates", label: "users.permissions.manageUpdates" },
]

function PermissionChecklist({
  selected,
  onChange,
  disabled = false,
}: {
  selected: UserPermission[]
  onChange: (permissions: UserPermission[]) => void
  disabled?: boolean
}) {
  const { t } = useTranslation("settings")
  const selectedPermissions = new Set(selected)

  const toggle = (permission: UserPermission, checked: boolean) => {
    const next = new Set(selectedPermissions)
    if (checked) {
      next.add(permission)
    } else {
      next.delete(permission)
    }
    onChange([...next])
  }

  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {permissionKeys.map((permission) => {
        const id = `permission-${permission.value}`
        return (
          <div key={permission.value} className="flex items-center gap-2">
            <Checkbox
              id={id}
              checked={selectedPermissions.has(permission.value)}
              disabled={disabled}
              onCheckedChange={(checked) => toggle(permission.value, checked === true)}
            />
            <Label htmlFor={id} className="cursor-pointer">
              {t(permission.label)}
            </Label>
          </div>
        )
      })}
    </div>
  )
}

export function UsersManager() {
  const { t } = useTranslation("settings")
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const users = useQuery({ queryKey: ["managed-users"], queryFn: () => api.listUsers() })
  const [createDialogOpen, setCreateDialogOpen] = useState(false)
  const [sharingDialogOpen, setSharingDialogOpen] = useState(false)
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [newRole, setNewRole] = useState<ManagedUser["role"]>("user")
  const [newPermissions, setNewPermissions] = useState<UserPermission[]>([])
  const [permissionsUser, setPermissionsUser] = useState<ManagedUser | null>(null)
  const [editedPermissions, setEditedPermissions] = useState<UserPermission[]>([])
  const [userToDelete, setUserToDelete] = useState<ManagedUser | null>(null)
  const create = useMutation({
    mutationFn: () => api.createUser({
      username,
      password,
      role: newRole,
      permissions: newRole === "admin" ? [] : newPermissions,
    }),
    onSuccess: () => {
      setUsername("")
      setPassword("")
      setNewRole("user")
      setNewPermissions([])
      setCreateDialogOpen(false)
      void queryClient.invalidateQueries({ queryKey: ["managed-users"] })
      void queryClient.invalidateQueries({ queryKey: ["share-target-users"] })
      toast.success(t("users.created"))
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : t("users.createFailed")),
  })
  const role = useMutation({
    mutationFn: ({ id, value }: { id: number; value: ManagedUser["role"] }) => api.updateUserRole(id, value),
    onSuccess: (_data, { id }) => {
      void queryClient.invalidateQueries({ queryKey: ["managed-users"] })
      if (id === user?.id) {
        void queryClient.invalidateQueries({ queryKey: ["auth", "user"] })
      }
      toast.success(t("users.roleUpdated"))
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : t("users.roleUpdateFailed")),
  })
  const permissions = useMutation({
    mutationFn: ({ id, values }: { id: number; values: UserPermission[] }) => api.updateUserPermissions(id, values),
    onSuccess: () => {
      setPermissionsUser(null)
      void queryClient.invalidateQueries({ queryKey: ["managed-users"] })
      toast.success(t("users.permissions.updated"))
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : t("users.permissions.updateFailed")),
  })
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteUser(id),
    onSuccess: () => {
      setUserToDelete(null)
      void queryClient.invalidateQueries({ queryKey: ["managed-users"] })
      void queryClient.invalidateQueries({ queryKey: ["share-target-users"] })
      toast.success(t("users.deleted"))
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : t("users.deleteFailed")),
  })

  if (user?.role !== "admin") {
    return <p className="text-sm text-muted-foreground">{t("users.adminOnly")}</p>
  }

  const openPermissionsDialog = (account: ManagedUser) => {
    setPermissionsUser(account)
    setEditedPermissions(account.permissions)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => setSharingDialogOpen(true)}>
          <Share2 className="mr-2 h-4 w-4" />
          {t("users.shareInstances")}
        </Button>
        <Button type="button" onClick={() => setCreateDialogOpen(true)}>
          <UserPlus className="mr-2 h-4 w-4" />
          {t("users.createUser")}
        </Button>
      </div>

      <div className="divide-y rounded-md border">
        {(users.data ?? []).map((account) => (
          <div key={account.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
            <span className="font-medium">{account.username}</span>
            <div className="flex items-center gap-2">
              <Select
                value={account.role}
                onValueChange={(value) => role.mutate({ id: account.id, value: parseUserRole(value) })}
              >
                <SelectTrigger className="w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="admin">{t("users.admin")}</SelectItem>
                  <SelectItem value="user">{t("users.user")}</SelectItem>
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={account.role === "admin"}
                onClick={() => openPermissionsDialog(account)}
              >
                <ShieldCheck className="mr-2 h-4 w-4" />
                {account.role === "admin" ? t("users.permissions.all") : t("users.permissions.button")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setUserToDelete(account)}
                disabled={account.id === user.id}
                aria-label={t("users.delete")}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          </div>
        ))}
      </div>

      <Editor
        open={createDialogOpen}
        onOpenChange={setCreateDialogOpen}
        title={t("users.createTitle")}
        description={t("users.createDescription")}
        submitLabel={t("users.create")}
        onSubmit={() => create.mutate()}
        pending={create.isPending}
        submitDisabled={!username || !password}
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="new-user-name">{t("users.username")}</Label>
            <Input id="new-user-name" value={username} onChange={(event) => setUsername(event.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="new-user-password">{t("users.password")}</Label>
            <Input id="new-user-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label>{t("users.role")}</Label>
            <Select value={newRole} onValueChange={(value) => setNewRole(parseUserRole(value))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="admin">{t("users.admin")}</SelectItem>
                <SelectItem value="user">{t("users.user")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>{t("users.permissions.button")}</Label>
            <PermissionChecklist selected={newPermissions} onChange={setNewPermissions} disabled={newRole === "admin"} />
          </div>
        </div>
      </Editor>

      <Editor
        open={permissionsUser !== null}
        onOpenChange={(open) => !open && setPermissionsUser(null)}
        title={t("users.permissions.title")}
        description={t("users.permissions.description", { username: permissionsUser?.username ?? "" })}
        submitLabel={t("users.permissions.save")}
        onSubmit={() => {
          if (permissionsUser) {
            permissions.mutate({ id: permissionsUser.id, values: editedPermissions })
          }
        }}
        pending={permissions.isPending}
        submitDisabled={!permissionsUser}
      >
        <PermissionChecklist selected={editedPermissions} onChange={setEditedPermissions} disabled={permissions.isPending} />
      </Editor>

      <ShareInstancesDialog open={sharingDialogOpen} onOpenChange={setSharingDialogOpen} />

      <ConfirmDialog
        open={userToDelete !== null}
        onOpenChange={(open) => !open && setUserToDelete(null)}
        title={t("users.deleteTitle")}
        description={t("users.deleteDescription", { username: userToDelete?.username ?? "" })}
        confirmLabel={t("users.delete")}
        onConfirm={async () => {
          if (userToDelete) {
            await remove.mutateAsync(userToDelete.id)
          }
        }}
      />
    </div>
  )
}
