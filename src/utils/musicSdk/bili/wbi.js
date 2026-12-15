import { toMD5 } from '../utils'
import { httpFetch } from '../../request'

const BILI_MIXIN = [46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52]

export const BILI_H = {
  Referer: 'https://www.bilibili.com/',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
}

let mixinKey = null
let cookie = ''
let initPromise = null

export const init = async() => {
  if (mixinKey) return
  if (initPromise) return initPromise
  initPromise = (async() => {
    const { body: nav } = await httpFetch('https://api.bilibili.com/x/web-interface/nav', { headers: BILI_H, timeout: 12000 }).promise
    const w = nav && nav.data && nav.data.wbi_img
    if (w) {
      const raw = w.img_url.split('/').pop().split('.')[0] + w.sub_url.split('/').pop().split('.')[0]
      // eslint-disable-next-line require-atomic-updates
      mixinKey = BILI_MIXIN.map(i => raw[i]).join('').slice(0, 32)
    }
    try {
      const { body: spi } = await httpFetch('https://api.bilibili.com/x/frontend/finger/spi', { headers: BILI_H, timeout: 12000 }).promise
      if (spi && spi.data) cookie = `buvid3=${spi.data.b_3}; buvid4=${spi.data.b_4}; b_nut=${Math.floor(Date.now() / 1000)}`
    } catch (_) {}
  })()
  try {
    await initPromise
  } finally {
    // eslint-disable-next-line require-atomic-updates
    initPromise = null
  }
}

export const getCookie = async() => {
  await init()
  return cookie
}

export const sign = params => {
  params.wts = Math.floor(Date.now() / 1000)
  const q = Object.keys(params).sort().map(k => `${encodeURIComponent(k)}=${encodeURIComponent(String(params[k]).replace(/[!'()*]/g, ''))}`).join('&')
  return q + '&w_rid=' + toMD5(q + mixinKey)
}

export const durSec = d => {
  if (!d) return 0
  const p = String(d).split(':').map(Number)
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : 0
}

const doSearch = async(str, page, limit) => {
  const p = { search_type: 'video', keyword: str, page, pagesize: limit || 30, web_location: 1430650 }
  const q = sign(p)
  const { body } = await httpFetch('https://api.bilibili.com/x/web-interface/wbi/search/type?' + q, { headers: Object.assign({}, BILI_H, { Cookie: cookie }), timeout: 15000 }).promise
  return body
}

export const searchRaw = async(str, page, limit) => {
  await init()
  if (!mixinKey) throw new Error('bili no wbi key')
  let body = await doSearch(str, page, limit)
  // -412/-799 多为 buvid 风控而非真限流：刷新 buvid+密钥重试一次，
  // 避免被 searchGuard 误判限流后施加 45s 冷却（冷却期内搜索瞬间失败）
  if (body && (body.code === -412 || body.code === -799)) {
    // eslint-disable-next-line require-atomic-updates
    mixinKey = null
    cookie = ''
    await init()
    if (mixinKey) body = await doSearch(str, page, limit)
  }
  if (body && (body.code === -412 || body.code === -799 || body.code === 429 || /too many|请求被拦截|风控|频繁/.test(body.message || ''))) {
    const e = new Error('bili rate limited'); e.rateLimited = true; throw e
  }
  if (body && body.code !== 0) {
    // 非限流错误码（如 -403 签名失效）不能静默返回空列表，否则用户只见"无结果"而无报错；
    // -403 时清空 mixinKey，下次调用重新 init 拉取轮换后的密钥
    // eslint-disable-next-line require-atomic-updates
    if (body.code === -403) mixinKey = null
    throw new Error(`bili search failed: ${body.code} ${body.message || ''}`)
  }
  // code 0 但首页空结果：多为 buvid 被软风控（B站返成功+空列表而非 -412），
  // 刷新 buvid+密钥重试一次，避免任意关键词都瞬间"到底啦"且 0 首
  if (page === 1 && body && body.code === 0 && !(body.data && body.data.result && body.data.result.length)) {
    // eslint-disable-next-line require-atomic-updates
    mixinKey = null
    cookie = ''
    await init()
    if (mixinKey) body = await doSearch(str, page, limit)
  }
  const list = (body && body.data && body.data.result) || []
  return {
    list,
    total: Number(body && body.data && body.data.numResults) || list.length,
  }
}
