/*
 * Copyright (c) 2025-2026, s0up and the autobrr contributors.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import type { User, UserRole } from "@/types"
import { getBaseUrl } from "./base-url"

export interface SavedSwitchUser {
  id: number
  username: string
  password: string
  role: UserRole
}

const STORAGE_KEY_PREFIX = "qui-saved-switch-users:"
const CHANGE_EVENT = "qui-saved-switch-users-changed"
const EMPTY_USERS: SavedSwitchUser[] = []
let cachedKey: string | null = null
let cachedRaw: string | null = null
let cachedUsers: SavedSwitchUser[] = EMPTY_USERS

function storageKey(): string {
  try {
    return `${STORAGE_KEY_PREFIX}${getBaseUrl()}`
  } catch {
    return `${STORAGE_KEY_PREFIX}/`
  }
}

function isSavedSwitchUser(value: unknown): value is SavedSwitchUser {
  if (!value || typeof value !== "object") {
    return false
  }

  const id = "id" in value ? value.id : undefined
  const username = "username" in value ? value.username : undefined
  const password = "password" in value ? value.password : undefined
  const role = "role" in value ? value.role : undefined

  return (
    typeof id === "number" &&
    Number.isInteger(id) &&
    id > 0 &&
    typeof username === "string" &&
    username.trim().length > 0 &&
    typeof password === "string" &&
    password.length > 0 &&
    (role === "admin" || role === "user")
  )
}

export function readSavedSwitchUsers(): SavedSwitchUser[] {
  if (typeof window === "undefined") {
    return EMPTY_USERS
  }

  try {
    const key = storageKey()
    const raw = window.localStorage.getItem(key)
    if (key === cachedKey && raw === cachedRaw) {
      return cachedUsers
    }

    cachedKey = key
    cachedRaw = raw
    if (!raw) {
      cachedUsers = EMPTY_USERS
      return cachedUsers
    }

    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      cachedUsers = EMPTY_USERS
      return cachedUsers
    }

    cachedUsers = parsed.filter(isSavedSwitchUser)
    return cachedUsers
  } catch {
    return EMPTY_USERS
  }
}

export function subscribeSavedSwitchUsers(listener: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {}
  }

  const handleChange = () => listener()
  window.addEventListener("storage", handleChange)
  window.addEventListener(CHANGE_EVENT, handleChange)
  return () => {
    window.removeEventListener("storage", handleChange)
    window.removeEventListener(CHANGE_EVENT, handleChange)
  }
}

function writeSavedSwitchUsers(users: SavedSwitchUser[]): void {
  if (typeof window === "undefined") {
    return
  }

  try {
    const key = storageKey()
    const serialized = JSON.stringify(users)
    window.localStorage.setItem(key, serialized)
    cachedKey = key
    cachedRaw = serialized
    cachedUsers = users
    window.dispatchEvent(new Event(CHANGE_EVENT))
  } catch {
    cachedUsers = users
  }
}

export function saveSwitchUser(user: User, password: string): SavedSwitchUser[] {
  if (!user.id || !password) {
    return readSavedSwitchUsers()
  }

  const record: SavedSwitchUser = {
    id: user.id,
    username: user.username,
    password,
    role: user.role === "admin" ? "admin" : "user",
  }
  const users = readSavedSwitchUsers().filter((saved) => saved.id !== record.id && saved.username !== record.username)
  users.push(record)
  writeSavedSwitchUsers(users)
  return users
}

export function removeSavedSwitchUser(id: number): SavedSwitchUser[] {
  const users = readSavedSwitchUsers().filter((saved) => saved.id !== id)
  writeSavedSwitchUsers(users)
  return users
}
