/*
 * Copyright (c) 2025-2026, s0up and the autobrr contributors.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import { useForm } from "@tanstack/react-form"
import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { MigrationHint } from "@/components/instances/MigrationHint"
import { PublicPeerAddressField } from "@/components/instances/PublicPeerAddressField"
import { Editor } from "@/components/kit/Editor"
import { Field } from "@/components/kit/Field"
import { SwitchRow } from "@/components/kit/SwitchRow"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useInstances } from "@/hooks/useInstances"
import { formatErrorMessage } from "@/lib/format-error-message"
import { DEFAULT_REANNOUNCE_SETTINGS, instanceUrlSchema } from "@/lib/instance-validation"
import type { Instance, InstanceClientType, InstanceFormData } from "@/types"

type InstanceAuthType = "none" | "usernamePassword" | "apiKey"

const DEFAULT_QBITTORRENT_HOST = "http://localhost:8080"
const DEFAULT_TRANSMISSION_HOST = "http://localhost:9091"

const TEXT_FIELDS = ["name", "host", "username", "password", "apiKey", "basicUsername", "basicPassword"] as const
type TextField = typeof TEXT_FIELDS[number]

interface InstanceFormProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  instance?: Instance
  onSuccess: () => void
}

function getInstanceAuthType(instance?: Instance): InstanceAuthType {
  if (instance?.clientType !== "transmission" && instance?.hasApiKey) {
    return "apiKey"
  }
  return instance?.username ? "usernamePassword" : "none"
}

function defaultHostForClientType(clientType: InstanceClientType): string {
  return clientType === "transmission" ? DEFAULT_TRANSMISSION_HOST : DEFAULT_QBITTORRENT_HOST
}

function getInstanceFormDefaults(instance?: Instance): InstanceFormData {
  const clientType: InstanceClientType = instance?.clientType ?? "qbittorrent"
  return {
    clientType,
    name: instance?.name ?? "",
    host: instance?.host ?? defaultHostForClientType(clientType),
    username: instance?.username ?? "",
    password: "",
    apiKey: clientType !== "transmission" && instance?.hasApiKey ? "<redacted>" : "",
    basicUsername: clientType !== "transmission" ? (instance?.basicUsername ?? "") : "",
    basicPassword: clientType !== "transmission" && instance?.basicUsername ? "<redacted>" : "",
    tlsSkipVerify: instance?.tlsSkipVerify ?? false,
    hasLocalFilesystemAccess: instance?.hasLocalFilesystemAccess ?? false,
    reannounceSettings: instance?.reannounceSettings ?? DEFAULT_REANNOUNCE_SETTINGS,
    publicPeerAddress: instance?.publicPeerAddress ?? "",
  }
}

function toSubmitData(data: InstanceFormData, authType: InstanceAuthType, showBasicAuth: boolean): InstanceFormData {
  let submitData: InstanceFormData

  if (showBasicAuth) {
    if (data.basicPassword === "<redacted>") {
      const { basicPassword, ...dataWithoutPassword } = data
      submitData = dataWithoutPassword
    } else {
      submitData = data
    }
  } else {
    submitData = { ...data, basicUsername: "", basicPassword: "" }
  }

  if (authType === "none") {
    submitData = { ...submitData, username: "", password: "", apiKey: "" }
  }

  if (authType === "usernamePassword") {
    submitData = { ...submitData, apiKey: "" }
    if (submitData.password === "") {
      const { password, ...rest } = submitData
      submitData = rest
    }
  }

  if (authType === "apiKey") {
    submitData = { ...submitData, username: "", password: "" }
    if (submitData.apiKey === "" || submitData.apiKey === "<redacted>") {
      const { apiKey, ...rest } = submitData
      submitData = rest
    }
  }

  return submitData
}

export function InstanceForm({ open, onOpenChange, instance, onSuccess }: InstanceFormProps) {
  const { t } = useTranslation("instances")
  const { createInstance, updateInstance, isCreating, isUpdating } = useInstances()
  const [clientType, setClientType] = useState<InstanceClientType>(() => instance?.clientType ?? "qbittorrent")

  const isTransmission = clientType === "transmission"
  const [showBasicAuth, setShowBasicAuth] = useState(!isTransmission && !!instance?.basicUsername)
  const [authType, setAuthType] = useState<InstanceAuthType>(() => getInstanceAuthType(instance))
  const [saveError, setSaveError] = useState<string>()
  const inputs = useRef<Partial<Record<TextField, HTMLInputElement | null>>>({})

  const switchClientType = (next: InstanceClientType) => {
    if (instance || next === clientType) {
      return
    }
    setClientType(next)
    if (next === "transmission" && authType === "apiKey") {
      setAuthType("none")
    }
    if (next === "transmission") {
      setShowBasicAuth(false)
    }
    const currentHost = form.getFieldValue("host")
    if (currentHost === DEFAULT_QBITTORRENT_HOST || currentHost === DEFAULT_TRANSMISSION_HOST) {
      form.setFieldValue("host", defaultHostForClientType(next))
    }
  }

  const save = (data: InstanceFormData) => {
    const effectiveAuthType: InstanceAuthType = isTransmission && authType === "apiKey" ? "none" : authType
    const submitData: InstanceFormData = {
      ...toSubmitData(data, effectiveAuthType, showBasicAuth && !isTransmission),
      clientType,
    }
    setSaveError(undefined)

    if (instance) {
      updateInstance({ id: instance.id, data: submitData }, {
        onSuccess: () => {
          toast.success(t("form.toast.instanceUpdatedTitle"), { description: t("form.toast.instanceUpdatedDescription") })
          onSuccess()
        },
        onError: (error) => setSaveError(error instanceof Error ? formatErrorMessage(error.message) : t("form.toast.updateFailedDescription")),
      })
    } else {
      createInstance(submitData, {
        onSuccess: () => {
          toast.success(t("form.toast.instanceCreatedTitle"), { description: t("form.toast.instanceCreatedDescription") })
          onSuccess()
        },
        onError: (error) => setSaveError(error instanceof Error ? formatErrorMessage(error.message) : t("form.toast.createFailedDescription")),
      })
    }
  }

  const form = useForm({
    defaultValues: getInstanceFormDefaults(instance),
    onSubmit: ({ value }) => save(value),
    onSubmitInvalid: ({ formApi }) => {
      const invalid = TEXT_FIELDS.find((name) => formApi.getFieldMeta(name)?.errors.length)
      if (invalid) inputs.current[invalid]?.focus()
    },
  })

  const inputRef = (name: TextField) => (input: HTMLInputElement | null) => {
    inputs.current[name] = input
  }
  const shownError = (meta: { isTouched: boolean; errors: unknown[] }) =>
    meta.isTouched && meta.errors[0] ? String(meta.errors[0]) : undefined

  return (
    <Editor
      open={open}
      onOpenChange={onOpenChange}
      title={instance ? t("form.editTitle") : t("form.addTitle")}
      description={instance ? undefined : t("form.addDescription")}
      submitLabel={instance ? t("form.buttons.updateInstance") : t("form.buttons.addInstance")}
      onSubmit={() => void form.handleSubmit()}
      pending={isCreating || isUpdating}
      error={saveError}
    >
      {!instance && <MigrationHint />}

      <Field label={t("form.labels.clientType")} help={t("form.labels.clientTypeDescription")}>
        <div className="grid grid-cols-2 gap-2" id="client-type">
          <Button
            type="button"
            variant={clientType === "qbittorrent" ? "default" : "outline"}
            disabled={!!instance}
            onClick={() => switchClientType("qbittorrent")}
          >
            {t("form.clientType.qbittorrent")}
          </Button>
          <Button
            type="button"
            variant={clientType === "transmission" ? "default" : "outline"}
            disabled={!!instance}
            onClick={() => switchClientType("transmission")}
          >
            {t("form.clientType.transmission")}
          </Button>
        </div>
      </Field>

      <form.Field
        name="name"
        validators={{ onChange: ({ value }) => !value ? t("form.validation.nameRequired") : undefined }}
      >
        {(field) => (
          <Field label={t("form.labels.instanceName")} error={shownError(field.state.meta)}>
            <Input
              ref={inputRef("name")}
              value={field.state.value}
              onBlur={field.handleBlur}
              onChange={(e) => field.handleChange(e.target.value)}
              placeholder={t("form.placeholders.instanceName")}
              autoComplete="off"
            />
          </Field>
        )}
      </form.Field>

      <form.Field
        name="host"
        validators={{
          onChange: ({ value }) => {
            const result = instanceUrlSchema.safeParse(value)
            return result.success ? undefined : result.error.issues[0]?.message
          },
        }}
      >
        {(field) => (
          <Field label={t("form.labels.url")} error={shownError(field.state.meta)}>
            <Input
              ref={inputRef("host")}
              value={field.state.value}
              onBlur={() => {
                field.handleBlur()
                const parsed = instanceUrlSchema.safeParse(field.state.value)
                if (parsed.success && parsed.data !== field.state.value) {
                  field.handleChange(parsed.data)
                }
              }}
              onChange={(e) => field.handleChange(e.target.value)}
              placeholder={isTransmission ? t("form.placeholders.transmissionUrl") : t("form.placeholders.url")}
              inputMode="url"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              className="font-mono text-13"
            />
          </Field>
        )}
      </form.Field>

      <Field
        label={isTransmission ? t("preferences.settingsPanel.labels.transmissionAuth") : t("form.labels.authType")}
        help={isTransmission ? t("preferences.settingsPanel.labels.transmissionAuthDescription") : t("form.labels.authTypeDescription")}
      >
        {(control) => (
          <Select value={authType} onValueChange={(value) => setAuthType(value as InstanceAuthType)}>
            <SelectTrigger {...control} className="w-full max-sm:data-[size=default]:h-10">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{t("form.authType.none")}</SelectItem>
              <SelectItem value="usernamePassword">{t("form.authType.usernamePassword")}</SelectItem>
              {!isTransmission && <SelectItem value="apiKey">{t("form.authType.apiKey")}</SelectItem>}
            </SelectContent>
          </Select>
        )}
      </Field>

      {authType === "usernamePassword" && (
        <div className="grid gap-5 sm:grid-cols-2">
          <form.Field
            name="username"
            validators={{ onChange: ({ value }) => !value?.trim() ? t("form.validation.usernameRequired") : undefined }}
          >
            {(field) => (
              <Field label={t("form.labels.username")} error={shownError(field.state.meta)}>
                <Input
                  ref={inputRef("username")}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                  placeholder={t("form.placeholders.username")}
                  autoComplete="off"
                  autoCapitalize="off"
                />
              </Field>
            )}
          </form.Field>

          <form.Field
            name="password"
            validators={{ onChange: ({ value }) => !value?.trim() && !instance?.username ? t("form.validation.passwordRequired") : undefined }}
          >
            {(field) => (
              <Field label={t("form.labels.password")} error={shownError(field.state.meta)}>
                <Input
                  ref={inputRef("password")}
                  type="password"
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                  placeholder={instance ? t("form.placeholders.passwordExisting") : t("form.placeholders.passwordNew")}
                  autoComplete="off"
                />
              </Field>
            )}
          </form.Field>
        </div>
      )}

      {!isTransmission && authType === "apiKey" && (
        <form.Field
          name="apiKey"
          validators={{
            onChange: ({ value }) => {
              const keepsSavedKey = instance?.hasApiKey && value === "<redacted>"
              return !keepsSavedKey && !value?.trim() ? t("form.validation.apiKeyRequired") : undefined
            },
          }}
        >
          {(field) => (
            <Field label={t("form.authType.apiKey")} error={shownError(field.state.meta)}>
              <Input
                ref={inputRef("apiKey")}
                type="password"
                value={field.state.value}
                onBlur={() => {
                  field.handleBlur()
                  if (instance?.hasApiKey && field.state.value === "") {
                    field.handleChange("<redacted>")
                  }
                }}
                onFocus={() => {
                  if (field.state.value === "<redacted>") {
                    field.handleChange("")
                  }
                }}
                onChange={(e) => field.handleChange(e.target.value)}
                placeholder={instance ? t("form.placeholders.apiKeyExisting") : t("form.placeholders.apiKeyNew")}
                autoComplete="off"
              />
            </Field>
          )}
        </form.Field>
      )}

      <div className="space-y-5 border-t pt-5">
        {!isTransmission && (
          <>
            <SwitchRow
              label={t("form.labels.httpBasicAuth")}
              help={t("form.labels.httpBasicAuthDescription")}
              checked={showBasicAuth}
              onCheckedChange={setShowBasicAuth}
            />

            {showBasicAuth && (
              <div className="grid gap-5 sm:grid-cols-2">
                <form.Field name="basicUsername">
                  {(field) => (
                    <Field label={t("form.labels.basicAuthUsername")}>
                      <Input
                        ref={inputRef("basicUsername")}
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        placeholder={t("form.placeholders.basicAuthUsername")}
                        autoComplete="off"
                        autoCapitalize="off"
                      />
                    </Field>
                  )}
                </form.Field>

                <form.Field
                  name="basicPassword"
                  validators={{ onChange: ({ value }) => value === "" ? t("form.validation.basicAuthPasswordRequired") : undefined }}
                >
                  {(field) => (
                    <Field label={t("form.labels.basicAuthPassword")} error={field.state.meta.errors[0] ? String(field.state.meta.errors[0]) : undefined}>
                      <Input
                        ref={inputRef("basicPassword")}
                        type="password"
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onFocus={() => {
                          if (field.state.value === "<redacted>") {
                            field.handleChange("")
                          }
                        }}
                        onChange={(e) => field.handleChange(e.target.value)}
                        placeholder={t("form.placeholders.basicAuthPassword")}
                        autoComplete="off"
                      />
                    </Field>
                  )}
                </form.Field>
              </div>
            )}
          </>
        )}

        <form.Field name="tlsSkipVerify">
          {(field) => (
            <SwitchRow
              label={t("form.labels.skipTlsVerification")}
              help={t("form.labels.skipTlsDescription")}
              checked={field.state.value}
              onCheckedChange={field.handleChange}
            />
          )}
        </form.Field>

        <form.Field name="hasLocalFilesystemAccess">
          {(field) => (
            <SwitchRow
              label={t("form.labels.localFilesystemAccess")}
              help={t("form.labels.localFilesystemDescription")}
              description={instance ? undefined : t("form.sshAfterSave")}
              checked={field.state.value}
              onCheckedChange={field.handleChange}
            />
          )}
        </form.Field>

        {instance && (
          <form.Field name="publicPeerAddress">
            {(field) => (
              <PublicPeerAddressField
                value={field.state.value ?? ""}
                resolvedValue={instance.resolvedPublicPeerAddress}
                onChange={field.handleChange}
              />
            )}
          </form.Field>
        )}
      </div>
    </Editor>
  )
}
