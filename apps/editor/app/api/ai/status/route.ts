import { publicAiStatus } from '@/lib/ai-chat-server'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export function GET(request: Request) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  return sceneApiJson(request, publicAiStatus())
}
