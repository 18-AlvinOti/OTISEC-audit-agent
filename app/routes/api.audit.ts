import type { Route } from './+types/api.audit'
import { requireAuthApi } from '@/lib/session.server'
import {
  AuditError, DEEPSEEK_MAX_TIMEOUT_MS, callDeepSeek, deepSeekModel, finalizeAudit, prepareAudit, resolveDeepSeekKey,
} from '@/lib/auditEngine.server'

// Vercel function limit for this route (Hobby max). DeepSeek thinking mode on large contracts
// can take a few minutes. The prompt/parse logic lives in app/lib/auditEngine.server.ts.
export const config = { maxDuration: 300 }

export async function action({ request }: Route.ActionArgs) {
  const startedAt = Date.now()
  await requireAuthApi(request)

  try {
    const { code, filename, readme, effort } = await request.json()

    if (!code || typeof code !== 'string') {
      return Response.json({ error: 'No code provided' }, { status: 400 })
    }

    // Reasoning effort — the UI exposes Medium (faster/cheaper) and
    // High (deeper reasoning). Anything else falls back to the model default (medium).
    const reasoningEffort: 'medium' | 'high' = effort === 'high' ? 'high' : 'medium'

    const { key: deepseekKey, candidates } = resolveDeepSeekKey()

    if (!deepseekKey) {
      // Names only (never values), so the cause is visible without opening Vercel.
      const seen = candidates.length ? `found ${candidates.join(', ')} but none has a value` : 'no variable with "deepseek" in its name is visible'
      return Response.json(
        {
          error: `DEEPSEEK_API_KEY is not set for this deployment (${seen}; environment: ${process.env.VERCEL_ENV || 'unknown'}). In Vercel → otisec-audit-agent → Settings → Environment Variables, add DEEPSEEK_API_KEY with "Production" ticked, then redeploy.`,
        },
        { status: 500 }
      )
    }

    const prepared = await prepareAudit({ code, filename, readme })

    // DeepSeek is the only provider.
    let rawText = ''
    const deepSeekTimeoutMs = Math.max(30_000, DEEPSEEK_MAX_TIMEOUT_MS - (Date.now() - startedAt))
    try {
      rawText = await callDeepSeek(deepseekKey, prepared.userPrompt, reasoningEffort, deepSeekTimeoutMs)
    } catch (err) {
      let detail: string
      if (err instanceof Response) detail = (await err.text().catch(() => '')) || `HTTP ${err.status}`
      else if (err instanceof Error) detail = err.name === 'AbortError' ? `DeepSeek timed out after ${Math.round(deepSeekTimeoutMs / 1000)}s` : err.message
      else detail = String(err)
      return Response.json({ error: `DeepSeek request failed: ${detail.slice(0, 400)}` }, { status: 502 })
    }
    if (!rawText.trim()) {
      return Response.json({ error: 'DeepSeek returned an empty response (the output may have hit the token limit) — try again or switch effort to Medium.' }, { status: 502 })
    }

    const result = await finalizeAudit(rawText, prepared)
    return Response.json({ ...result, servedBy: 'DeepSeek', model: deepSeekModel(reasoningEffort) })
  } catch (err: unknown) {
    if (err instanceof AuditError) return Response.json({ error: err.message }, { status: err.status })
    if (err instanceof Response) return err
    const message = err instanceof Error ? err.message : 'Unknown error'
    return Response.json({ error: `Server error: ${message}` }, { status: 500 })
  }
}
