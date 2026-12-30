import type * as ClaudeAgentSdk from '@anthropic-ai/claude-agent-sdk'
import { memoizeSuccessfulLoad } from '#shared/concurrency/memoize-successful-load'
import { ensureClaudeSdk } from './claude-sdk-runtime'

// Lazy import confines SDK env mutation to structured Claude.
export const loadClaudeAgentSdk = memoizeSuccessfulLoad(
  async (): Promise<typeof ClaudeAgentSdk> => {
    const url = await ensureClaudeSdk()
    return import(/* @vite-ignore */ url)
  }
)
