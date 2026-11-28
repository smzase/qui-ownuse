/*
 * Copyright (c) 2026, s0up and the autobrr contributors.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useSyncStreamManager } from "@/contexts/SyncStreamContext"
import { useTorrentSelectionContext } from "@/contexts/TorrentSelectionContext"
import { useAbortOnUnmount } from "@/hooks/useAbortOnUnmount"
import { api } from "@/lib/api"
import { cn } from "@/lib/utils"
import { useQueryClient } from "@tanstack/react-query"
import { RefreshCw } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

export function TorrentRefreshButton({ instanceIds, onRefresh }: {
  instanceIds: number[]
  onRefresh: () => void
}) {
  const { t } = useTranslation("common")
  const queryClient = useQueryClient()
  const { resetInstanceStreams } = useSyncStreamManager()
  const { dispatch: dispatchSelection } = useTorrentSelectionContext()
  const [refreshing, setRefreshing] = useState(false)
  const requestRef = useAbortOnUnmount()

  const refresh = async () => {
    if (requestRef.controller || instanceIds.length === 0) return
    const controller = new AbortController()
    requestRef.controller = controller
    setRefreshing(true)
    try {
      const results = await Promise.allSettled(instanceIds.map(id => api.refreshTorrents(id, controller.signal)))
      if (controller.signal.aborted) return
      if (results.some(result => result.status === "rejected")) {
        toast.error(t("header.forceRefreshError"))
        return
      }

      const listQueries = {
        predicate: (query: { queryKey: readonly unknown[] }) =>
          query.queryKey[0] === "torrents-list" &&
          (query.queryKey[1] === 0 || (typeof query.queryKey[1] === "number" && instanceIds.includes(query.queryKey[1])) || query.queryKey[8] === true),
      }
      await queryClient.cancelQueries(listQueries)
      if (controller.signal.aborted) return
      resetInstanceStreams(instanceIds)
      queryClient.removeQueries(listQueries)
      dispatchSelection({ type: "clear" })
      onRefresh()
      toast.success(t("header.forceRefreshSuccess"))
    } catch {
      if (!controller.signal.aborted) toast.error(t("header.forceRefreshError"))
    } finally {
      if (!controller.signal.aborted) {
        requestRef.controller = null
        setRefreshing(false)
      }
    }
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("header.forceRefresh")}
          aria-busy={refreshing}
          disabled={refreshing || instanceIds.length === 0}
          onClick={() => void refresh()}
        >
          <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{t("header.forceRefresh")}</TooltipContent>
    </Tooltip>
  )
}
