/*
 * Copyright (c) 2025-2026, s0up and the autobrr contributors.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import { findInstanceMarkIcon } from "@/components/instances/marks/instance-mark-icons"
import { MarkGlyph } from "@/components/instances/marks/InstanceMarkIcon"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from "@/components/ui/dropdown-menu"
import { NAV_ITEMS, type NavItem } from "@/components/layout/navigation"
import { BetaBadge } from "@/components/transfers/BetaBadge"
import { UnifiedScopeDropdownSection } from "@/components/layout/UnifiedScopeDropdownSection"
import { Logo } from "@/components/ui/Logo"
import { NapsterLogo } from "@/components/ui/NapsterLogo"
import { Separator } from "@/components/ui/separator"
import { SwizzinLogo } from "@/components/ui/SwizzinLogo"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { TruncatedText } from "@/components/ui/truncated-text"
import { SystemNoticeList } from "@/components/ui/SystemNoticeList"
import { UpdateBanner } from "@/components/ui/UpdateBanner"
import { useAuth } from "@/hooks/useAuth"
import { useCrossSeedInstanceState } from "@/hooks/useCrossSeedInstanceState"
import { usePersistedCompactViewState } from "@/hooks/usePersistedCompactViewState"
import { useTransferQueue } from "@/hooks/useTransferQueue"
import { usePersistedUnifiedInstanceFilter } from "@/hooks/usePersistedUnifiedInstanceFilter"
import { usePersistedSidebarNavigation, type SidebarNavigationId } from "@/hooks/usePersistedSidebarNavigation"
import { useTheme } from "@/hooks/useTheme"
import { changeLanguage, languageNames, supportedLanguages } from "@/i18n"
import { api } from "@/lib/api"
import { useClientSettingsSettled } from "@/lib/client-settings"
import { getAppVersion } from "@/lib/build-info"
import { demoLinks, isDemo } from "@/lib/demo"
import { useInstanceMark } from "@/lib/instance-marks"
import { ALL_INSTANCES_ID, instanceInitials, normalizeUnifiedInstanceIds } from "@/lib/instances"
import { cn, collapseRowClassName } from "@/lib/utils"
import { useQuery } from "@tanstack/react-query"
import { Link, useLocation, useNavigate, useSearch } from "@tanstack/react-router"
import { navigateWithSearch } from "@/lib/router-search"
import { themeArea } from "@/lib/theme-areas"
import type { InstanceClientType } from "@/types"
import {
  ArrowDown,
  ArrowUp,
  Check,
  Code,
  Copyright,
  Globe,
  Loader2,
  Ellipsis,
  LogOut,
  PanelLeftClose,
  PanelLeftDashed,
  PanelLeftOpen,
  Pin,
  Rss,
  SearchCode,
  Settings2
} from "lucide-react"
import { useCallback, useMemo, useState, type MouseEvent, type ReactElement, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

const rowClassName = "relative flex items-center gap-3 rounded-md px-3 py-1.5 text-sm font-medium short:py-1 short:text-13/5"
const iconOnlyRowClassName = "overflow-hidden whitespace-nowrap"
const rowStateClassName = (isActive: boolean) => isActive? "bg-sidebar-primary text-sidebar-primary-foreground": "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground hover:transition-colors hover:duration-200 hover:ease-out"
const footerButtonClassName = "h-6 w-6 text-sidebar-foreground/40 hover:text-sidebar-foreground"

const navigationById = new Map<string, NavItem>(NAV_ITEMS.map(item => [item.id, item]))

function IconOnlyLabel({ show, label, children }: { show: boolean; label: ReactNode; children: ReactElement }) {
  return (
    <Tooltip delayDuration={150} disabled={!show}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right" className="max-w-64 break-words text-xs">{label}</TooltipContent>
    </Tooltip>
  )
}

const morphClassName = (shown: boolean) => cn("transition-[opacity,scale] duration-200 ease-out motion-reduce:transition-none", !shown && "scale-50 opacity-0")

interface SidebarMarkProps {
  instanceId: number
  clientType?: InstanceClientType
  autoLetters: string
  iconOnly: boolean
  isActive: boolean
  problem?: boolean
}

function SidebarMark({ instanceId, clientType, autoLetters, iconOnly, isActive, problem }: SidebarMarkProps) {
  const [mark] = useInstanceMark(instanceId)
  const letters = findInstanceMarkIcon(mark.icon) ? "" : mark.letters || autoLetters
  const showLetters = iconOnly && letters !== ""
  return (
    <span className="relative size-4 shrink-0">
      <MarkGlyph mark={mark} clientType={clientType} problem={problem} colored={!isActive} className={morphClassName(!showLetters)} />
      {letters && (
        <MarkGlyph mark={mark} clientType={clientType} letters={letters} problem={problem} colored={!isActive} className={cn("absolute inset-0", morphClassName(showLetters))} />
      )}
    </span>
  )
}

interface SidebarProps {
  iconOnly: boolean
  onToggleIconOnly?: () => void
  onHide?: () => void
  flyout?: boolean
  onPin?: () => void
}

function SidebarHeaderButton({ label, tooltipSide, onClick, disabled, className, children }: { label: string; tooltipSide: "right" | "bottom"; onClick?: (event: MouseEvent<HTMLButtonElement>) => void; disabled?: boolean; className?: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild onFocus={(event) => { if (!event.currentTarget.matches(":focus-visible")) event.preventDefault() }}>
        <Button
          variant="ghost"
          size="icon"
          className={cn("h-7 w-7 flex-shrink-0 bg-sidebar text-sidebar-foreground/50 hover:text-sidebar-foreground", className)}
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side={tooltipSide} className="text-xs">{label}</TooltipContent>
    </Tooltip>
  )
}

export function Sidebar({ iconOnly, onToggleIconOnly, onHide, flyout = false, onPin }: SidebarProps) {
  const { t, i18n } = useTranslation("common")
  const location = useLocation()
  const navigate = useNavigate()
  const routeSearch = useSearch({ strict: false }) as Record<string, unknown> | undefined
  const { logout } = useAuth()
  const { theme } = useTheme()
  const [sidebarNavigation, setSidebarNavigation] = usePersistedSidebarNavigation()
  const [customizerOpen, setCustomizerOpen] = useState(false)
  const transferQueue = useTransferQueue()
  const settingsSettled = useClientSettingsSettled()

  const { data: instances } = useQuery({
    queryKey: ["instances"],
    queryFn: () => api.getInstances(),
  })
  const activeInstances = useMemo(
    () => (instances ?? []).filter(instance => instance.isActive),
    [instances]
  )
  const qbittorrentInstances = useMemo(
    () => activeInstances.filter(instance => instance.clientType !== "transmission"),
    [activeInstances]
  )
  const transmissionInstances = useMemo(
    () => activeInstances.filter(instance => instance.clientType === "transmission"),
    [activeInstances]
  )
  const hasActiveQbittorrent = qbittorrentInstances.length > 0
  const orderedNavigation = useMemo(
    () => sidebarNavigation.order
      .map(id => navigationById.get(id))
      .filter((item): item is NavItem => item !== undefined),
    [sidebarNavigation.order]
  )
  const visibleNavigation = useMemo(
    () => orderedNavigation.filter(item => !sidebarNavigation.hidden.some(hiddenId => hiddenId === item.id) && (item.id !== "rss" || hasActiveQbittorrent)),
    [hasActiveQbittorrent, orderedNavigation, sidebarNavigation.hidden]
  )
  const moveNavigationItem = useCallback((id: SidebarNavigationId, direction: -1 | 1) => {
    setSidebarNavigation(previous => {
      const index = previous.order.indexOf(id)
      const targetIndex = index + direction
      if (id === "dashboard" || index < 1 || targetIndex < 1 || targetIndex >= previous.order.length) {
        return previous
      }

      const order = [...previous.order]
      const current = order[index]
      order[index] = order[targetIndex]
      order[targetIndex] = current
      return { ...previous, order }
    })
  }, [setSidebarNavigation])
  const toggleNavigationItem = useCallback((id: SidebarNavigationId, visible: boolean) => {
    if (id === "dashboard") return
    setSidebarNavigation(previous => ({
      ...previous,
      hidden: visible
        ? previous.hidden.filter(hiddenId => hiddenId !== id)
        : [...previous.hidden, id],
    }))
  }, [setSidebarNavigation])
  const activeInstanceIds = useMemo(
    () => activeInstances.map(instance => instance.id),
    [activeInstances]
  )
  const activeInstanceInitialsById = useMemo(() => {
    const initials = instanceInitials(activeInstances.map(instance => instance.name))
    return new Map(activeInstances.map((instance, index) => [instance.id, initials[index] ?? ""]))
  }, [activeInstances])
  const [persistedUnifiedFilter, saveUnifiedFilter] = usePersistedUnifiedInstanceFilter()
  const normalizedUnifiedInstanceIds = useMemo(
    () => normalizeUnifiedInstanceIds(persistedUnifiedFilter, activeInstanceIds),
    [persistedUnifiedFilter, activeInstanceIds]
  )
  const effectiveUnifiedInstanceIds = normalizedUnifiedInstanceIds.length > 0? normalizedUnifiedInstanceIds: activeInstanceIds
  const isAllInstancesActive = location.pathname === "/instances" || location.pathname === "/instances/"
  const hasMultipleActiveInstances = activeInstances.length > 1
  const applyUnifiedScope = useCallback((nextIds: number[]) => {
    const normalizedIds = normalizeUnifiedInstanceIds(nextIds, activeInstanceIds)
    saveUnifiedFilter(normalizedIds)
    const nextSearch: Record<string, unknown> = isAllInstancesActive ? { ...(routeSearch || {}) } : {}

    navigateWithSearch({
      navigate,
      to: "/instances",
      search: nextSearch,
      replace: isAllInstancesActive,
    })
  }, [activeInstanceIds, isAllInstancesActive, navigate, routeSearch, saveUnifiedFilter])
  const toggleUnifiedScopeInstance = useCallback((instanceId: number) => {
    const currentlySelected = effectiveUnifiedInstanceIds.includes(instanceId)
    const nextIds = currentlySelected? effectiveUnifiedInstanceIds.filter(id => id !== instanceId): [...effectiveUnifiedInstanceIds, instanceId]

    if (nextIds.length === 0) {
      return
    }

    applyUnifiedScope(nextIds)
  }, [applyUnifiedScope, effectiveUnifiedInstanceIds])
  const hasConfiguredInstances = (instances?.length ?? 0) > 0

  const { state: crossSeedInstanceState } = useCrossSeedInstanceState()

  const appVersion = getAppVersion()

  const brand = (
    <span className="flex items-center gap-2">
      {theme === "swizzin" ? (
        <SwizzinLogo className="h-5 w-5" />
      ) : theme === "napster" ? (
        <NapsterLogo className="h-5 w-5" />
      ) : (
        <Logo className="h-5 w-5" />
      )}
      qui
    </span>
  )

  const fadeClassName = "transition-opacity duration-200 motion-reduce:transition-none"
  const labelClassName = cn(fadeClassName, iconOnly && "opacity-0")
  const rowLabelClassName = (fullWidthClassName: string) => cn("flex min-w-0 flex-1 items-center gap-3 whitespace-nowrap", labelClassName, iconOnly && [fullWidthClassName, "shrink-0"])
  const swapClassName = (shown: boolean) => cn("transition-opacity duration-100 motion-reduce:transition-none", shown ? "delay-100" : "opacity-0")
  const cornerDotClassName = cn("absolute left-[31px] top-1 h-1.5 w-1.5 rounded-full", fadeClassName, !iconOnly && "opacity-0")
  const languageItems = supportedLanguages.map((lng) => (
    <DropdownMenuItem
      key={lng}
      onClick={() => changeLanguage(lng)}
      className="flex items-center justify-between gap-4"
    >
      {languageNames[lng]}
      {i18n.language === lng && <Check className="h-3.5 w-3.5" />}
    </DropdownMenuItem>
  ))
  const iconOnlyToggleLabel = iconOnly ? t("sidebar.expandSidebar") : t("sidebar.collapseToIcons")
  const IconOnlyToggleIcon = iconOnly ? PanelLeftOpen : PanelLeftClose
  const { viewMode } = usePersistedCompactViewState("desktop")

  const renderInstanceLink = (instance: { id: number; name: string; connected?: boolean; clientType?: InstanceClientType }) => {
    const instancePath = `/instances/${instance.id}`
    const isActive = location.pathname === instancePath || location.pathname.startsWith(`${instancePath}/`)
    const csState = crossSeedInstanceState[instance.id]
    const hasRss =
      instance.clientType !== "transmission" &&
      (csState?.rssEnabled || csState?.rssRunning)
    const hasSearch = csState?.searchRunning

    return (
      <IconOnlyLabel
        key={instance.id}
        show={iconOnly}
        label={(
          <>
            {instance.name}
            {!instance.connected && <span className="block opacity-70">{t("header.disconnected")}</span>}
            {hasRss && <span className="block opacity-70">{csState?.rssRunning ? t("sidebar.rssRunning") : t("sidebar.rssEnabled")}</span>}
            {hasSearch && <span className="block opacity-70">{t("sidebar.scanRunning")}</span>}
          </>
        )}
      >
        <Link
          to="/instances/$instanceId"
          params={{ instanceId: instance.id.toString() }}
          className={cn(rowClassName, iconOnly && iconOnlyRowClassName, rowStateClassName(isActive))}
        >
          <SidebarMark
            instanceId={instance.id}
            clientType={instance.clientType}
            autoLetters={activeInstanceInitialsById.get(instance.id) ?? ""}
            iconOnly={iconOnly}
            isActive={isActive}
            problem={!instance.connected}
          />
          <span className={rowLabelClassName("min-w-44")}>
            <TruncatedText className="max-w-36" openOnTap={false}>{instance.name}</TruncatedText>
            <span className="ml-auto flex items-center gap-1.5">
              {hasRss && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="flex items-center">
                      {csState?.rssRunning ? (
                        <Loader2 className={cn(
                          "h-3 w-3 animate-spin",
                          isActive ? "text-sidebar-primary-foreground/70" : "text-sidebar-foreground/70"
                        )} />
                      ) : (
                        <Rss className={cn(
                          "h-3 w-3",
                          isActive ? "text-sidebar-primary-foreground/70" : "text-sidebar-foreground/70"
                        )} />
                      )}
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="text-xs">
                    {csState?.rssRunning ? t("sidebar.rssRunning") : t("sidebar.rssEnabled")}
                  </TooltipContent>
                </Tooltip>
              )}
              {hasSearch && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="flex items-center">
                      <SearchCode className={cn(
                        "h-3 w-3",
                        isActive ? "text-sidebar-primary-foreground/70" : "text-sidebar-foreground/70"
                      )} />
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="text-xs">
                    {t("sidebar.scanRunning")}
                  </TooltipContent>
                </Tooltip>
              )}
            </span>
          </span>
        </Link>
      </IconOnlyLabel>
    )
  }

  return (
    <div {...themeArea("app-sidebar")} className="flex h-full w-full flex-col border-r bg-sidebar border-sidebar-border">
      <div className={cn("flex flex-shrink-0 items-center pl-6 pr-[18px]", viewMode === "dense" ? "h-12" : "h-16")}>
        <h2 inert={iconOnly} className={cn("flex min-w-0 flex-1 items-center overflow-hidden whitespace-nowrap text-lg font-semibold text-sidebar-foreground", labelClassName)}>
          {isDemo ? (
            <a href="/" target="_top" className="flex items-center gap-2 hover:opacity-80">{brand}</a>
          ) : brand}
        </h2>
        <div className="sticky right-[18px] -ml-1.5 flex flex-shrink-0 items-center gap-0.5">
          {!isDemo && !iconOnly && (
            <SidebarHeaderButton
              label={t("sidebar.customize")}
              tooltipSide="bottom"
              onClick={() => setCustomizerOpen(true)}
              disabled={!settingsSettled}
            >
              <Settings2 className="h-4 w-4" />
            </SidebarHeaderButton>
          )}
          {flyout ? (
            <SidebarHeaderButton label={t("sidebar.keepOpen")} tooltipSide="bottom" onClick={onPin} disabled={!settingsSettled}>
              <Pin className="h-4 w-4" />
            </SidebarHeaderButton>
          ) : (
            <>
              {!iconOnly && onHide && (
                <SidebarHeaderButton
                  label={t("sidebar.hideSidebar")}
                  tooltipSide="bottom"
                  onClick={onHide}
                  disabled={!settingsSettled}
                  className="transition-[opacity,visibility] delay-300 duration-150 starting:invisible starting:opacity-0 motion-reduce:transition-none motion-reduce:delay-0"
                >
                  <PanelLeftDashed className="h-4 w-4" />
                </SidebarHeaderButton>
              )}
              <SidebarHeaderButton label={iconOnlyToggleLabel} tooltipSide={iconOnly ? "right" : "bottom"} onClick={(event) => { if (event.detail <= 1) onToggleIconOnly?.() }} disabled={!settingsSettled}>
                <IconOnlyToggleIcon className="h-4 w-4" />
              </SidebarHeaderButton>
            </>
          )}
        </div>
      </div>

      <Dialog open={customizerOpen} onOpenChange={setCustomizerOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("sidebar.customizeTitle")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-1">
            {sidebarNavigation.order.map((id, index) => {
              const item = navigationById.get(id)
              if (!item) return null
              const isDashboard = id === "dashboard"
              const isVisible = isDashboard || !sidebarNavigation.hidden.includes(id)
              return (
                <div key={id} className="flex items-center gap-2 rounded-md border px-3 py-2">
                  <Checkbox
                    checked={isVisible}
                    disabled={isDashboard}
                    onCheckedChange={(checked) => toggleNavigationItem(id, checked === true)}
                    aria-label={isVisible ? t("sidebar.hideItem", { item: t(item.titleKey) }) : t("sidebar.showItem", { item: t(item.titleKey) })}
                  />
                  <span className="min-w-0 flex-1 truncate text-sm">{t(item.titleKey)}</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    disabled={isDashboard || index <= 1}
                    onClick={() => moveNavigationItem(id, -1)}
                    aria-label={t("sidebar.moveUp")}
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    disabled={isDashboard || index === sidebarNavigation.order.length - 1}
                    onClick={() => moveNavigationItem(id, 1)}
                    aria-label={t("sidebar.moveDown")}
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )
            })}
          </div>
        </DialogContent>
      </Dialog>

      <nav className={cn("flex flex-1 min-h-0 flex-col overflow-y-auto px-3", iconOnly && "[scrollbar-width:none]")}>
        <div className="space-y-0.5 short:space-y-px">
          {!isDemo && visibleNavigation.map((item) => {
            const Icon = item.icon
            const isActive = item.isActive? item.isActive(location.pathname, location.search): location.pathname === item.href

            const title = t(item.titleKey)
            const queued = item.id === "transfers" && transferQueue > 0 ? t("nav.transfersQueued", { count: transferQueue }) : null

            return (
              <IconOnlyLabel
                key={item.id}
                show={iconOnly}
                label={queued ? <>{title}<span className="block opacity-70">{queued}</span></> : title}
              >
                <Link
                  to={item.href}
                  params={item.params}
                  search={item.search}
                  className={cn(rowClassName, iconOnly && iconOnlyRowClassName, rowStateClassName(isActive))}
                >
                  <Icon className="h-4 w-4 flex-shrink-0" />
                  <span className={rowLabelClassName("min-w-45")}>
                    {title}
                    {item.id === "transfers" && <BetaBadge />}
                    {queued && (
                      <span
                        className="ml-auto min-w-5 rounded-full bg-primary px-1.5 text-center text-xs text-primary-foreground"
                        aria-label={queued}
                      >
                        {transferQueue}
                      </span>
                    )}
                  </span>
                  {queued && (
                    <span className={cn(cornerDotClassName, isActive ? "bg-sidebar-primary-foreground" : "bg-primary")} aria-hidden="true" />
                  )}
                </Link>
              </IconOnlyLabel>
            )
          })}
          {isDemo && demoLinks.map((link) => (
            <IconOnlyLabel key={link.href} show={iconOnly} label={t(link.labelKey)}>
              <a
                href={link.href}
                target="_top"
                className={cn(rowClassName, iconOnly && iconOnlyRowClassName, "text-sidebar-foreground transition-all duration-200 ease-out hover:bg-sidebar-accent hover:text-sidebar-accent-foreground")}
              >
                <link.icon className="h-4 w-4 flex-shrink-0" />
                <span className={labelClassName}>{t(link.labelKey)}</span>
              </a>
            </IconOnlyLabel>
          ))}
        </div>

        <Separator className="my-2 short:my-1.5" />

        <div className={cn("shrink-0", collapseRowClassName(iconOnly))}>
          <p className="min-h-0 overflow-hidden whitespace-nowrap px-3 text-xs font-semibold uppercase tracking-wider text-sidebar-foreground/70">
            {t("sidebar.instances")}
          </p>
        </div>
        <div className={cn("mt-1 space-y-0.5 overflow-y-auto short:space-y-px", iconOnly ? "[scrollbar-width:none]" : "pr-1", hasMultipleActiveInstances ? "min-h-24" : "shrink-0")}>
          {hasMultipleActiveInstances && (
            <>
              {iconOnly ? (
                <IconOnlyLabel
                  show
                  label={(
                    <>
                      {t("unifiedScope.unified")}
                      {effectiveUnifiedInstanceIds.length !== activeInstances.length && (
                        <span className="block tabular-nums opacity-70">{effectiveUnifiedInstanceIds.length}/{activeInstances.length}</span>
                      )}
                    </>
                  )}
                >
                  <Link to="/instances" className={cn(rowClassName, iconOnlyRowClassName, rowStateClassName(isAllInstancesActive))}>
                    <SidebarMark instanceId={ALL_INSTANCES_ID} autoLetters="" iconOnly isActive={isAllInstancesActive} />
                    <span className="opacity-0">{t("unifiedScope.unified")}</span>
                  </Link>
                </IconOnlyLabel>
              ) : (
                <UnifiedScopeDropdownSection
                  activeInstances={activeInstances}
                  effectiveUnifiedInstanceIds={effectiveUnifiedInstanceIds}
                  isAllInstancesRoute={isAllInstancesActive}
                  onResetUnifiedScope={() => applyUnifiedScope(activeInstanceIds)}
                  onToggleUnifiedScopeInstance={toggleUnifiedScopeInstance}
                  scopeKeyPrefix="sidebar-scope"
                  variant="sidebar"
                />
              )}
              <Separator className="my-1" />
            </>
          )}
          {qbittorrentInstances.map((instance) => renderInstanceLink(instance))}
          {transmissionInstances.length > 0 && (
            <>
              {qbittorrentInstances.length > 0 && <Separator className="my-1.5" />}
              {transmissionInstances.map((instance) => renderInstanceLink(instance))}
            </>
          )}
          {activeInstances.length === 0 && !iconOnly && (
            <p className="px-3 py-2 text-sm text-sidebar-foreground/50">
              {hasConfiguredInstances ? t("sidebar.allInstancesDisabled") : t("sidebar.noInstancesConfigured")}
            </p>
          )}
        </div>

        <div className="mt-auto space-y-3 pt-2 empty:hidden">
          <SystemNoticeList iconOnly={iconOnly} />
          <UpdateBanner iconOnly={iconOnly} installInSettings={flyout} />
        </div>
      </nav>

      <div className="flex-shrink-0 px-3 pt-1.5 pb-2">
        <Separator className="mb-1.5" />

        <div className={cn("relative flex items-center justify-between pl-3", iconOnly && "w-58")}>
          <div className={cn("flex min-w-0 flex-col gap-1 text-10 text-sidebar-foreground/40 select-none whitespace-nowrap", swapClassName(!iconOnly))}>
            <TruncatedText className="font-medium text-sidebar-foreground/50">{t("sidebar.version", { version: appVersion })}</TruncatedText>
            <div className="flex items-center gap-1">
              <Copyright className="h-2.5 w-2.5" />
              <span>{new Date().getFullYear()} autobrr</span>
            </div>
          </div>
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    inert={!iconOnly}
                    className={cn(footerButtonClassName, "absolute left-2", swapClassName(iconOnly))}
                    aria-label={t("kit.moreActions")}
                  >
                    <Ellipsis className="h-3.5 w-3.5" />
                  </Button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent side="right" className="text-xs">
                {t("kit.moreActions")}
              </TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end" side="right">
              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                {t("sidebar.version", { version: appVersion })}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {!isDemo && (
                <DropdownMenuItem onClick={() => setCustomizerOpen(true)} disabled={!settingsSettled}>
                  <Settings2 className="h-4 w-4" />
                  {t("sidebar.customize")}
                </DropdownMenuItem>
              )}
              {onHide && (
                <DropdownMenuItem onClick={onHide} disabled={!settingsSettled}>
                  <PanelLeftDashed className="h-4 w-4" />
                  {t("sidebar.hideSidebar")}
                </DropdownMenuItem>
              )}
              <DropdownMenuSub>
                <DropdownMenuSubTrigger className="gap-2">
                  <Globe className="h-4 w-4 text-muted-foreground" />
                  {t("sidebar.language")}
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>{languageItems}</DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuItem asChild>
                <a href="https://github.com/autobrr/qui" target="_blank" rel="noopener noreferrer">
                  <Code className="h-4 w-4" />
                  {t("sidebar.viewOnGitHub")}
                </a>
              </DropdownMenuItem>
              {!isDemo && (
                <DropdownMenuItem onClick={() => logout()}>
                  <LogOut className="h-4 w-4" />
                  {t("sidebar.logout")}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <div inert={iconOnly} className={cn("flex shrink-0 items-center gap-0.5", labelClassName)}>
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className={footerButtonClassName}
                      aria-label={t("sidebar.language")}
                    >
                      <Globe className="h-3.5 w-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent side="top" className="text-xs">
                  {t("sidebar.language")}
                </TooltipContent>
              </Tooltip>
              <DropdownMenuContent align="end" side="top">
                {languageItems}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="ghost"
              size="icon"
              className={footerButtonClassName}
              asChild
            >
              <a
                href="https://github.com/autobrr/qui"
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("sidebar.viewOnGitHub")}
              >
                <Code className="h-3.5 w-3.5" />
              </a>
            </Button>
            {!isDemo && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className={footerButtonClassName}
                    onClick={() => logout()}
                    aria-label={t("sidebar.logout")}
                  >
                    <LogOut className="h-3.5 w-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top" className="text-xs">
                  {t("sidebar.logout")}
                </TooltipContent>
              </Tooltip>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
