import sharp from 'sharp'
import { db } from './db'
import { storage } from './storage'
import { UPLOAD_TTL_DAYS } from './config'

export async function saveAsset(userId: string, buf: Buffer, kind: string, opts: { aigc?: boolean; meta?: object; ttlDays?: number } = {}) {
  const m = await sharp(buf).metadata()
  const ext = m.format === 'png' ? 'png' : 'jpg'
  const key = await storage.put(buf, ext)
  const ttl = opts.ttlDays ?? (kind === 'upload' ? UPLOAD_TTL_DAYS : undefined)
  return db.asset.create({
    data: {
      userId,
      kind,
      storageKey: key,
      mime: ext === 'png' ? 'image/png' : 'image/jpeg',
      width: m.width ?? 0,
      height: m.height ?? 0,
      aigc: !!opts.aigc,
      meta: JSON.stringify(opts.meta ?? {}),
      expiresAt: ttl ? new Date(Date.now() + ttl * 86400_000) : null,
    },
  })
}

export async function loadOwnedAsset(userId: string, id: string) {
  const a = await db.asset.findFirst({ where: { id, userId } })
  if (!a) return null
  return { asset: a, buf: await storage.get(a.storageKey) }
}

export const assetUrl = (id: string) => `/api/assets/${id}/file`

export const publicAsset = (a: { id: string; kind: string; width: number; height: number; aigc: boolean; meta: string; createdAt: Date }) => ({
  id: a.id,
  kind: a.kind,
  width: a.width,
  height: a.height,
  aigc: a.aigc,
  meta: JSON.parse(a.meta || '{}'),
  url: assetUrl(a.id),
  createdAt: a.createdAt,
})
