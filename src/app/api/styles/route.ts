import { CREATIVE_STYLES } from '@/lib/config'
import { ok } from '@/lib/http'

export const GET = () =>
  ok({ styles: CREATIVE_STYLES.map(({ key, name, desc, hot, group, aspect, units, options, shots, notFor, multiPerson }) => ({ key, name, desc, hot: !!hot, group, aspect, units, options, shots: shots.map((s) => s.name), notFor, multiPerson: !!multiPerson })) })
