import { formatPlayCount, formatPlayTime } from '../../index'
import { getView } from './view'
import { searchRaw } from './wbi'

// 与移动端详情分页器 LIST_LOAD_LIMIT=30 对齐，避免移动端二次切块
const PAGE_SIZE = 30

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

export default {
  limit: 30,

  search(str, page = 1, limit = this.limit) {
    return searchRaw(str, page, limit).then(({ list, total }) => {
      const cards = list.filter(s => s && s.bvid).map(mapCard)
      return {
        list: cards,
        limit,
        total: Math.max(cards.length, total),
        source: 'bili',
      }
    })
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
