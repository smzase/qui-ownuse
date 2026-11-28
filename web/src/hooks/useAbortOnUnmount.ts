/*
 * Copyright (c) 2026, s0up and the autobrr contributors.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import { useEffect, useState } from "react"

export interface AbortControllerSlot {
  controller: AbortController | null
  abort: () => void
}

export function useAbortOnUnmount(): AbortControllerSlot {
  const [slot] = useState<AbortControllerSlot>(() => ({
    controller: null,
    abort() {
      this.controller?.abort()
    },
  }))

  useEffect(() => {
    return () => {
      slot.abort()
    }
  }, [slot])

  return slot
}
