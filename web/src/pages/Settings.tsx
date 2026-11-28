/*
 * Copyright (c) 2025-2026, s0up and the autobrr contributors.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import { DisplayProfilesSettings } from "@/components/display-profiles/DisplayProfilesSettings"
import { IndexersPage } from "@/components/indexers/IndexersPage"
import { Section } from "@/components/kit/Section"
import { SectionedPage, type SectionNavGroup } from "@/components/layout/SectionedPage"
import { ApiKeysManager } from "@/components/settings/ApiKeysManager"
import { ApplicationInfoPanel } from "@/components/settings/ApplicationSettings"
import { ArrInstancesManager } from "@/components/settings/ArrInstancesManager"
import { ClientApiKeysManager } from "@/components/settings/ClientApiKeysManager"
import { ExternalProgramsManager } from "@/components/settings/ExternalProgramsManager"
import { GazelleSettingsCard } from "@/components/settings/GazelleSettingsCard"
import { InstancesManager } from "@/components/settings/InstancesSettings"
import { LogSettingsPanel } from "@/components/settings/LogSettingsPanel"
import { NotificationsManager } from "@/components/settings/NotificationsManager"
import { TorznabSearchCachePanel } from "@/components/settings/SearchCacheSettings"
import { SecuritySettings } from "@/components/settings/SecuritySettings"
import { StatisticsSettingsCard } from "@/components/settings/StatisticsSettingsCard"
import { DEFAULT_SETTINGS_TAB, SETTINGS_NAV_GROUPS, type SettingsTab } from "@/components/settings/tabs"
import { TimeLanguageSettings } from "@/components/settings/TimeLanguageSettings"
import { TrackerCustomizationsManager } from "@/components/settings/TrackerCustomizationsManager"
import { UsersManager } from "@/components/settings/UsersManager"
import { ShareSettingsForm } from "@/components/shares/ShareSettingsForm"
import { ThemeSelector } from "@/components/themes/ThemeSelector"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/hooks/useAuth"
import { api } from "@/lib/api"
import { withBasePath } from "@/lib/base-url"
import type { SettingsSearch } from "@/routes/_authenticated/settings"
import { useQuery } from "@tanstack/react-query"
import { ExternalLink } from "lucide-react"
import { useTranslation } from "react-i18next"

interface SettingsProps {
  search: SettingsSearch
  onSearchChange: (search: SettingsSearch, options?: { replace: boolean }) => void
}

export function Settings({ search, onSearchChange }: SettingsProps) {
  const { t } = useTranslation("settings")
  const { user } = useAuth()
  const canManageGlobalSettings = user?.role === "admin" || user?.permissions?.includes("manage_global_settings") === true
  const canManageExternalPrograms = user?.role === "admin" || user?.permissions?.includes("manage_external_programs") === true
  const canManageNotifications = user?.role === "admin" || user?.permissions?.includes("manage_notifications") === true
  const canManageARR = user?.role === "admin" || user?.permissions?.includes("manage_arr") === true
  const canManageTrackerCustomizations = user?.role === "admin" || user?.permissions?.includes("manage_tracker_customizations") === true
  const canManageLogs = user?.role === "admin" || user?.permissions?.includes("manage_logs") === true
  const canAccessTab = (tab: SettingsTab) => {
    switch (tab) {
      case "users":
        return user?.role === "admin"
      case "indexers":
      case "search-cache":
      case "themes":
      case "shares":
      case "statistics":
        return canManageGlobalSettings
      case "trackers":
        return canManageTrackerCustomizations
      case "external-programs":
        return canManageExternalPrograms
      case "notifications":
        return canManageNotifications
      case "integrations":
        return canManageARR
      case "logs":
        return canManageLogs
      default:
        return true
    }
  }
  const requestedTab = search.tab ?? DEFAULT_SETTINGS_TAB
  const resolvedTab: SettingsTab = canAccessTab(requestedTab) ? requestedTab : DEFAULT_SETTINGS_TAB
  const navGroups: SectionNavGroup<SettingsTab>[] = SETTINGS_NAV_GROUPS.map(group => ({
    label: "labelKey" in group ? t(group.labelKey) : undefined,
    sections: group.tabs.filter(entry => canAccessTab(entry.tab)).map(entry => ({ value: entry.tab, label: t(entry.labelKey) })),
  })).filter(group => group.sections.length > 0)
  const appInfoQuery = useQuery({
    queryKey: ["application-info"],
    queryFn: () => api.getApplicationInfo(),
    staleTime: 30 * 1000,
  })

  return (
    <SectionedPage
      title={t("title")}
      description={t("description")}
      groups={navGroups}
      section={resolvedTab}
      defaultSection={DEFAULT_SETTINGS_TAB}
      onSectionChange={(tab, options) => onSearchChange({ tab: tab && canAccessTab(tab) ? tab : DEFAULT_SETTINGS_TAB }, options)}
    >
      {(activeTab) => (
        <>
          {activeTab === "application" && (
            <ApplicationInfoPanel openUpdate={search.modal === "install-update"} onUpdateOpened={() => onSearchChange({ ...search, modal: undefined })} />
          )}

          {user?.role === "admin" && activeTab === "users" && (
            <Section title={t("users.title")} description={t("users.description")}>
              <UsersManager />
            </Section>
          )}

          {activeTab === "instances" && (
            <InstancesManager search={search} onSearchChange={onSearchChange} />
          )}

          {activeTab === "indexers" && (
            <>
              <IndexersPage />
              <GazelleSettingsCard />
            </>
          )}

          {activeTab === "trackers" && (
            <TrackerCustomizationsManager />
          )}

          {activeTab === "search-cache" && (
            <TorznabSearchCachePanel />
          )}

          {activeTab === "integrations" && (
            <ArrInstancesManager />
          )}

          {activeTab === "client-api" && (
            <ClientApiKeysManager />
          )}

          {activeTab === "api" && (
            <Section
              title={t("apiKeys.cardTitle")}
              description={t("apiKeys.cardDescription")}
              actions={
                <Button variant="outline" size="sm" asChild>
                  <a href={withBasePath("api/docs")} target="_blank" rel="noopener noreferrer">
                    {t("apiKeys.apiDocs")}
                    <ExternalLink />
                  </a>
                </Button>
              }
            >
              <ApiKeysManager authMode={appInfoQuery.data?.authMode} authModeLoading={appInfoQuery.isLoading} />
            </Section>
          )}

          {activeTab === "external-programs" && (
            <ExternalProgramsManager />
          )}

          {activeTab === "shares" && (
            <ShareSettingsForm />
          )}

          {activeTab === "notifications" && (
            <NotificationsManager />
          )}

          {activeTab === "datetime" && (
            <TimeLanguageSettings />
          )}

          {activeTab === "display-profiles" && (
            <DisplayProfilesSettings />
          )}

          {activeTab === "statistics" && (
            <StatisticsSettingsCard />
          )}

          {activeTab === "themes" && (
            <ThemeSelector openMenu={search.modal === "theme-menu"} onMenuOpened={() => onSearchChange({ ...search, modal: undefined })} />
          )}

          {activeTab === "security" && (
            <SecuritySettings />
          )}

          {activeTab === "logs" && (
            <LogSettingsPanel />
          )}
        </>
      )}
    </SectionedPage>
  )
}
