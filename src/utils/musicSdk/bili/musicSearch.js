import { formatPlayTime } from '../../index'
import { toMD5 } from '../utils'
import { httpFetch } from '../../request'

const BILI_MIXIN = [46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52]
const BILI_H = {
  Referer: 'https://www.bilibili.com/',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
}
let mixinKey = null
let cookie = ''

const init = async() => {
  if (mixinKey) return
  const { body: nav } = await httpFetch('https://api.bilibili.com/x/web-interface/nav', { headers: BILI_H, timeout: 12000 }).promise
  const w = nav && nav.data && nav.data.wbi_img
  if (w) {
    const raw = w.img_url.split('/').pop().split('.')[0] + w.sub_url.split('/').pop().split('.')[0]
    mixinKey = BILI_MIXIN.map(i => raw[i]).join('').slice(0, 32)
  }
  try {
    const { body: spi } = await httpFetch('https://api.bilibili.com/x/frontend/finger/spi', { headers: BILI_H, timeout: 12000 }).promise
    if (spi && spi.data) cookie = `buvid3=${spi.data.b_3}; buvid4=${spi.data.b_4}; b_nut=${Math.floor(Date.now() / 1000)}`
  } catch (_) {}
}

const sign = params => {
  params.wts = Math.floor(Date.now() / 1000)
  const q = Object.keys(params).sort().map(k => `${encodeURIComponent(k)}=${encodeURIComponent(String(params[k]).replace(/[!'()*]/g, ''))}`).join('&')
  return q + '&w_rid=' + toMD5(q + mixinKey)
}

const durSec = d => {
  if (!d) return 0
  const p = String(d).split(':').map(Number)
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : 0
}

export default {
  limit: 30,
  total: 0,
  page: 0,
  allPage: 1,
  musicSearch(str, page, limit) {
    return init().then(() => {
      if (!mixinKey) throw new Error('bili no wbi key')
      const p = { search_type: 'video', keyword: str, page, pagesize: limit || 30, web_location: 1430650 }
      const q = sign(p)
      return httpFetch('https://api.bilibili.com/x/web-interface/wbi/search/type?' + q, { headers: Object.assign({}, BILI_H, { Cookie: cookie }), timeout: 15000 }).promise
    }).then(({ body }) => {
      if (body && (body.code === -412 || body.code === 429 || /too many|请求被拦截|风控/.test(body.message || ''))) {
        const e = new Error('bili rate limited'); e.rateLimited = true; throw e
      }
      return (body && body.data && body.data.result) || []
    })
  },
  handleResult(rawList) {
    if (!rawList) return []
    return rawList.map(s => {
      let pic = s.pic || ''
      if (pic.startsWith('//')) pic = 'https:' + pic
      const types = [{ type: '128k', size: null }]
      const _types = { '128k': { size: null } }
      return {
        singer: s.author || '',
        name: String(s.title || '').replace(/<[^>]+>/g, ''),
        albumName: '',
        albumId: '',
        source: 'bili',
        interval: formatPlayTime(durSec(s.duration)),
        songmid: s.bvid,
        img: pic,
        lrc: null,
        types,
        _types,
        typeUrl: {},
      }
    })
  },
  search(str, page = 1, limit, retryNum = 0) {
    if (++retryNum > 3) return Promise.reject(new Error('try max num'))
    if (limit == null) limit = this.limit
    return this.musicSearch(str, page, limit).then(rawList => {
      const list = this.handleResult(rawList)
      this.total = list.length
      this.page = page
      this.allPage = 1
      return { list, allPage: this.allPage, limit: this.limit, total: this.total, source: 'bili' }
    }).catch(err => {
      if (err && err.rateLimited) throw new Error('请求过于频繁，B站已限流，请稍后再试')
      if (retryNum < 3) return new Promise(resolve => setTimeout(resolve, 800 * retryNum)).then(() => this.search(str, page, limit, retryNum))
      throw err
    })
  },
}
