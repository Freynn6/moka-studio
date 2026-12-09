// 对象存储接口。本地开发写磁盘；生产实现一个 OSS 版本（私有桶 + 签名 URL）替换即可。
import { promises as fs } from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

export interface Storage {
  put(data: Buffer, ext: string): Promise<string>
  get(key: string): Promise<Buffer>
  remove(key: string): Promise<void>
}

class LocalStorage implements Storage {
  constructor(private root: string) {}
  private file(key: string) {
    if (!/^[a-z0-9/._-]+$/i.test(key) || key.includes('..')) throw new Error('bad storage key')
    return path.join(this.root, key)
  }
  async put(data: Buffer, ext: string) {
    const d = new Date()
    const key = `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}.${ext}`
    const f = this.file(key)
    await fs.mkdir(path.dirname(f), { recursive: true })
    await fs.writeFile(f, data)
    return key
  }
  get(key: string) {
    return fs.readFile(this.file(key))
  }
  async remove(key: string) {
    await fs.rm(this.file(key), { force: true })
  }
}

export const storage: Storage = new LocalStorage(path.resolve(process.env.STORAGE_DIR || './storage'))
