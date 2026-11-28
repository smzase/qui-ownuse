/*
 * Copyright (c) 2025-2026, s0up and the autobrr contributors.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

const setupAt: string | undefined = undefined

export const usePremiumAccess = () => ({
  data: { hasPremiumAccess: true, isSupporter: false, setupAt },
  isLoading: false,
  isError: false,
  error: null,
  refetch: () => Promise.resolve({ hasPremiumAccess: true, isSupporter: false }),
})

export const useHasPremiumAccess = () => ({
  hasPremiumAccess: true,
  isSupporter: false,
  setupAt,
  isLoading: false,
  isError: false,
})
