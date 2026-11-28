/*
 * Copyright (c) 2025-2026, s0up and the autobrr contributors.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import { useCallback } from "react"
import { useClientSetting } from "@/lib/client-settings"

const MIN_ZOOM = 50
const MAX_ZOOM = 200
const ZOOM_STEP = 5
const STORAGE_KEY = "qui-zoom-level"

function parseZoom(raw: string): number {
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isFinite(parsed) || parsed < MIN_ZOOM || parsed > MAX_ZOOM) {
    throw new Error("invalid zoom level")
  }
  return parsed
}

function clampZoom(value: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value))
}

export function usePersistedZoomLevel(defaultZoom: number = 100) {
  const [zoomLevel, setStoredZoom] = useClientSetting<number>(STORAGE_KEY, {
    defaultValue: defaultZoom,
    parse: parseZoom,
    serialize: (value) => String(clampZoom(value)),
  })

  const setZoomLevel = useCallback((next: number | ((prev: number) => number)) => {
    setStoredZoom((prev) => clampZoom(typeof next === "function" ? next(prev) : next))
  }, [setStoredZoom])

  const zoomIn = useCallback(() => {
    setZoomLevel((prev) => prev + ZOOM_STEP)
  }, [setZoomLevel])

  const zoomOut = useCallback(() => {
    setZoomLevel((prev) => prev - ZOOM_STEP)
  }, [setZoomLevel])

  const resetZoom = useCallback(() => {
    setZoomLevel(100)
  }, [setZoomLevel])

  return { zoomLevel, setZoomLevel, zoomIn, zoomOut, resetZoom, minZoom: MIN_ZOOM, maxZoom: MAX_ZOOM } as const
}
