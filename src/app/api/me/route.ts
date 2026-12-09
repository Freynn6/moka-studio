import { currentUser, maskPhone } from '@/lib/auth'
import { quotaSummary } from '@/lib/quota'
import { ok, route } from '@/lib/http'

export const GET = route(async () => {
  const u = await currentUser()
  if (!u) return ok({ user: null })
  return ok({ user: { id: u.id, phone: maskPhone(u.phone) }, quota: await quotaSummary(u.id) })
})
