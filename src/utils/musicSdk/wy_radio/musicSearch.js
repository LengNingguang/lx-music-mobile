import { formatPlayTime } from '../../index'
import { eapiRequest } from '../wy/utils/index'

// 网易电台/播客搜索：cloudsearch(type=1009) 得电台 → dj/program/byradio 得声音节目。
// 节目音频即网易歌曲(mainSong.id)，故条目 source 标 'wy'，播放/歌词/封面复用现有 wy 适配器与聚合 wy 引擎。
const COOKIE = 'os=pc; appver=2.10.13; channel=netease; osver=Microsoft-Windows-10-Professional-build-19045-64bit'
const MAX_RADIOS = 4
const PROGRAMS_PER_RADIO = 30

const norm = s => String(s == null ? '' : s).toLowerCase().replace(/\s|'|\.|,|，|&|"|、|\(|\)|（|）|`|~|-|<|>|\||\/|\]|\[|!|！/g, '')
const isMatch = (name, kw) => {
  const a = norm(name)
  const b = norm(kw)
  if (!b) return true
  return a.includes(b) || b.includes(a)
}

export default {
  limit: 30,
  total: 0,
  page: 0,
  allPage: 1,
  musicSearch(str, page, limit) {
    return eapiRequest('/api/cloudsearch/pc', {
      s: str,
      type: 1009, // 1: 单曲, 1009: 电台
      limit: 20,
      total: true,
      offset: 0,
    }, COOKIE).promise.then(async(resp) => {
      const body = resp.body
      if (resp.statusCode === 429 || (body && (body.code === 406 || body.code === 429))) {
        const e = new Error('too many requests'); e.rateLimited = true; throw e
      }
      const radios = (body && body.result && body.result.djRadios) || []
      const programs = []
      for (const radio of radios.slice(0, MAX_RADIOS)) {
        try {
          const { body: pb } = await eapiRequest('/api/dj/program/byradio', {
            radioId: radio.id,
            limit: PROGRAMS_PER_RADIO,
            offset: 0,
            asc: false,
          }, COOKIE).promise
          if (pb && (pb.code === 406 || pb.code === 429)) break
          for (const p of (pb && pb.programs) || []) {
            if (p && p.mainSong && p.mainSong.id && isMatch(p.name, str)) {
              programs.push({ program: p, radio })
            }
          }
        } catch (_) { /* 单个电台失败忽略 */ }
        await new Promise(resolve => setTimeout(resolve, 350))
      }
      return programs
    })
  },
  handleResult(rawList) {
    if (!rawList) return []
    return rawList.map(({ program: p, radio }) => {
      const song = p.mainSong || {}
      const types = [{ type: '128k', size: null }]
      const _types = { '128k': { size: null } }
      const singer = (song.ar && song.ar.length ? song.ar.map(a => a.name).join('、') : '') || (radio.dj && radio.dj.nickname) || radio.name || ''
      return {
        singer,
        name: p.name,
        albumName: radio.name || '',
        albumId: radio.id,
        source: 'wy',
        interval: formatPlayTime((p.duration || 0) / 1000),
        songmid: song.id,
        img: p.coverUrl || (song.al && song.al.picUrl) || '',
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
    return this.musicSearch(str, page, limit).then(programs => {
      const list = this.handleResult(programs)
      this.total = list.length
      this.page = page
      this.allPage = 1
      return {
        list,
        allPage: this.allPage,
        limit: this.limit,
        total: this.total,
        source: 'wy_radio',
      }
    }).catch(err => {
      if (err && err.rateLimited) throw new Error('请求过于频繁，网易已限流，请约 1 分钟后再试')
      if (retryNum < 3) return new Promise(resolve => setTimeout(resolve, 800 * retryNum)).then(() => this.search(str, page, limit, retryNum))
      throw err
    })
  },
}
