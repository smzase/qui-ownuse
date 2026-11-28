/*
 * Copyright (c) 2025-2026, s0up and the autobrr contributors.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import type { Category } from "@/types"

export interface InstanceMetadata {
  categories: Record<string, Category>
  tags: string[]
  placeholder?: true
}

const CACHE_PREFIX = "qui.instance-meta-cache."
const CACHE_TTL_MS = 10 * 60 * 1000

interface CacheEntry {
  data: InstanceMetadata
  timestamp: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function isCategoryRecord(value: unknown): value is Record<string, Category> {
  if (!isRecord(value)) return false
  return Object.values(value).every((entry) => isRecord(entry) && typeof entry.name === "string" && typeof entry.savePath === "string")
}

function isCacheEntry(value: unknown): value is CacheEntry {
  if (!isRecord(value) || typeof value.timestamp !== "number" || !isRecord(value.data)) {
    return false
  }
  const { categories, tags } = value.data
  return isCategoryRecord(categories) && Array.isArray(tags) && tags.every((tag) => typeof tag === "string")
}

export function getCachedInstanceMetadata(instanceId: number): InstanceMetadata | undefined {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + instanceId)
    if (!raw) return undefined
    const parsed: unknown = JSON.parse(raw)
    if (!isCacheEntry(parsed)) return undefined
    if (Date.now() - parsed.timestamp > CACHE_TTL_MS) return undefined
    return parsed.data
  } catch {
    return undefined
  }
}

export function setCachedInstanceMetadata(instanceId: number, data: InstanceMetadata): void {
  try {
    const entry: CacheEntry = { data, timestamp: Date.now() }
    localStorage.setItem(CACHE_PREFIX + instanceId, JSON.stringify(entry))
  } catch {
    return
  }
}
