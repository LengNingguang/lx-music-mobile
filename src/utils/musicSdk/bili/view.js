import { httpFetch } from '../../request'
import { BILI_H } from './wbi'

const CACHE_TTL = 10 * 60 * 1000
const cache = new Map()

// songList 与 lyric 共用同一份 view 数据；同 bvid 的多个分P只发一次请求
export const getView = bvid => {
  const key = String(bvid)
  const hit = cache.get(key)
  if (hit && Date.now() - hit.time < CACHE_TTL) return hit.promise
  const entry = {
    time: Date.now(),
    promise: httpFetch(`https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(key)}`, { headers: BILI_H, timeout: 12000 }).promise
      .then(({ body }) => {
        if (!body || body.code !== 0 || !body.data) throw new Error('bili view failed')
        return body.data
      })
      .catch(err => {
        cache.delete(key)
        throw err
      }),
  }
  cache.set(key, entry)
  return entry.promise
}
