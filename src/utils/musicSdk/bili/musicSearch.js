import { formatPlayTime } from '../../index'
import { durSec, searchRaw } from './wbi'

export default {
  limit: 30,
  total: 0,
  page: 0,
  allPage: 1,
  musicSearch(str, page, limit) {
    return searchRaw(str, page, limit).then(({ list }) => list)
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
