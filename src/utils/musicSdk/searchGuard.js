// 本地每平台搜索节流 + 限流冷却：避免短时高频请求触发上游反爬（网易 406 / QQ 2001 等）。
// 仅管控外部搜索调用；适配器内部带 retryNum 的重试递归原样放行，不重置其重试计数。
const MIN_INTERVAL = 1000 // 同一平台两次搜索的最小间隔(ms)
const COOLDOWN = 45000 // 命中限流后该平台的冷却时长(ms)
const state = {}

const isRateLimitErr = err => {
  if (!err) return false
  if (err.rateLimited) return true
  return /频繁|限流|冷却|too many|rate.?limit|风控|拦截|406|429|2001|搜索失败/i.test(String(err.message || err))
}

export const applySearchGuard = sources => {
  for (const { id, name } of sources.sources) {
    const ms = sources[id] && sources[id].musicSearch
    if (!ms || typeof ms.search !== 'function' || ms.__searchGuarded) continue
    ms.__searchGuarded = true
    const orig = ms.search.bind(ms)
    const st = state[id] || (state[id] = { last: 0, cooldownUntil: 0 })
    ms.search = (str, page, limit, retryNum = 0) => {
      if (retryNum) return orig(str, page, limit, retryNum)
      const now = Date.now()
      if (now < st.cooldownUntil) {
        return Promise.reject(new Error(`「${name}」搜索冷却中，请 ${Math.ceil((st.cooldownUntil - now) / 1000)} 秒后再试`))
      }
      const wait = Math.max(0, st.last + MIN_INTERVAL - now)
      st.last = now + wait
      const exec = () => orig(str, page, limit).catch(err => {
        if (isRateLimitErr(err)) st.cooldownUntil = Date.now() + COOLDOWN
        throw err
      })
      return wait > 0 ? new Promise(resolve => setTimeout(resolve, wait)).then(exec) : exec()
    }
  }
}
