import { formatPlayCount, formatPlayTime } from '../../index'
import { httpFetch } from '../../request'
import { getView } from './view'
import { BILI_H, getCookie, searchRaw } from './wbi'

// 与移动端详情分页器 LIST_LOAD_LIMIT=30 对齐，避免移动端二次切块
const PAGE_SIZE = 30
const BATCH_URL = 'https://api.bilibili.com/x/v3/fav/resource/infos?platform=web&resources='

const stripHtml = str => String(str == null ? '' : str).replace(/<[^>]+>/g, '')
const fixPic = str => {
  const pic = String(str || '')
  return pic.startsWith('//') ? 'https:' + pic : pic
}

const mapCard = s => {
  const play = Number(s.play) || 0
  return {
    id: s.bvid,
    name: stripHtml(s.title),
    author: s.author || '',
    img: fixPic(s.pic),
    desc: stripHtml(s.description) || '点开加载该视频的全部分P',
    play_count: play ? formatPlayCount(play) : undefined,
    source: 'bili',
  }
}

const isRateLimited = body => body && (body.code === -412 || body.code === -799 || body.code === 429 || /too many|请求被拦截|风控|频繁/.test(body.message || ''))

const getPageCounts = async(aids) => {
  const ids = [...new Set(aids.map(a => Number(a)).filter(a => Number.isInteger(a) && a > 0))]
  if (!ids.length) return null
  try {
    const { body } = await httpFetch(BATCH_URL + ids.map(a => `${a}:2`).join(','), {
      headers: Object.assign({}, BILI_H, { Cookie: await getCookie() }),
      timeout: 8000,
    }).promise
    if (isRateLimited(body)) {
      const e = new Error('bili rate limited')
      e.rateLimited = true
      throw e
    }
    const data = body && (Array.isArray(body.data) ? body.data : (body.data && body.data.medias))
    if (!Array.isArray(data)) return null
    const map = new Map()
    data.forEach(item => {
      const pages = Number(item && item.page)
      if (item && item.id && pages > 0) map.set(String(item.id), pages)
    })
    // 无任何有效 page 视为接口异常，降级为不过滤
    return map.size ? map : null
  } catch (err) {
    if (err && err.rateLimited) throw err
    return null
  }
}

export default {
  limit: 30,

  async search(str, page = 1, limit = this.limit) {
    const { list, total } = await searchRaw(str, page, limit)
    const valid = list.filter(s => s && s.bvid)
    const pageCounts = valid.length ? await getPageCounts(valid.map(s => s.aid)) : null
    const cards = (pageCounts ? valid.filter(s => (pageCounts.get(String(s.aid)) || 0) > 1) : valid).map(mapCard)
    return {
      list: cards,
      limit,
      total: Math.max(cards.length, total),
      source: 'bili',
    }
  },

  async getListDetail(bvid, page = 1) {
    const id = String(bvid || '').trim()
    if (!/^BV[0-9A-Za-z]+$/.test(id)) throw new Error('bili songlist: bad bvid')
    const data = await getView(id)
    const pages = Array.isArray(data.pages) && data.pages.length
      ? data.pages
      : [{ cid: data.cid, page: 1, part: data.title, duration: data.duration }]
    const start = Math.max(0, (page - 1) * PAGE_SIZE)
    const list = []
    for (let i = start; i < Math.min(pages.length, start + PAGE_SIZE); i++) {
      const part = pages[i] || {}
      if (!part.cid) continue
      const pageNo = part.page || i + 1
      const songmid = pages.length > 1 ? `${id}_${part.cid}` : id
      list.push({
        singer: (data.owner && data.owner.name) || '',
        name: part.part || `${data.title || id} P${pageNo}`,
        albumName: data.title || '',
        albumId: id,
        source: 'bili',
        interval: formatPlayTime(Number(part.duration) || 0),
        songmid,
        img: fixPic(part.first_frame) || fixPic(data.pic) || '',
        lrc: null,
        types: [{ type: '128k', size: null }],
        _types: { '128k': { size: null } },
        typeUrl: {},
      })
    }
    return {
      list,
      page,
      limit: PAGE_SIZE,
      total: pages.length,
      source: 'bili',
      info: {
        name: data.title || '',
        img: fixPic(data.pic) || '',
        desc: stripHtml(data.desc),
        author: (data.owner && data.owner.name) || '',
        play_count: formatPlayCount(Number(data.stat && data.stat.view) || 0),
      },
    }
  },

  getDetailPageUrl(bvid) {
    return `https://www.bilibili.com/video/${String(bvid || '').split('_')[0]}`
  },
}
