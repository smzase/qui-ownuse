/*
 * Copyright (c) 2025-2026, s0up and the autobrr contributors.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import { useCallback, useMemo } from "react"
import { useClientSetting } from "@/lib/client-settings"
import { encodeUnifiedInstanceIds, parseUnifiedInstanceIds } from "@/lib/instances"

const STORAGE_KEY = "qui-bulk-add-torrent-instances"

const parseRaw = (raw: string): string => raw
const serializeRaw = (value: string): string => value

export function usePersistedBulkAddTorrentInstances(): [
  readonly number[],
  (ids: readonly number[]) => void
] {
  const [storedString, setStoredString] = useClientSetting<string>(STORAGE_KEY, {
    defaultValue: "",
    parse: parseRaw,
    serialize: serializeRaw,
  })

  const persistedIds = useMemo(
    () => parseUnifiedInstanceIds(storedString),
    [storedString]
  )

  const saveSelection = useCallback((ids: readonly number[]) => {
    setStoredString(encodeUnifiedInstanceIds(ids) ?? "")
  }, [setStoredString])

  return [persistedIds, saveSelection]
}
