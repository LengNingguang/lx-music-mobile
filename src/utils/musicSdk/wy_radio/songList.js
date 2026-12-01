import { formatPlayCount, formatPlayTime } from '../../index'
import { formatSingerName } from '../utils'
import { eapiRequest } from '../wy/utils/index'

// 电台只在搜索页歌单 Tab 暴露：search 只返回电台卡片（1 次请求），
// 节目列表等用户点开后再按页懒加载，避免搜索阶段逐电台拉节目触发限流。
// byradio 实测单次上限 500 条（limit 更大也会被截断到 500），大页偶发 -601，故定长 500 + 重试。
const COOKIE = 'os=pc; appver=2.10.13; channel=netease; osver=Microsoft-Windows-10-Professional-build-19045-64bit'
const PAGE_SIZE = 500
const MAX_RETRY = 2
const MIN_INTERVAL = 1000

const radioMeta = new Map()
// 已确立的节目总数下界（单调不减）：瞬态空页/短页不能把列表收敛成"到底啦~"
const radioTotal = new Map()

const rememberRadio = radio => {
  if (!radio || !radio.id) return
  if (radioMeta.size > 500) radioMeta.clear()
  const key = String(radio.id)
  const prev = radioMeta.get(key) || {}
  // byradio 返回的 radio.dj 常为 null，合并时保留搜索接口给出的 DJ / 播放量
  radioMeta.set(key, {
    name: radio.name || prev.name || '',
    img: radio.picUrl || prev.img || '',
    desc: radio.desc || prev.desc || '',
    author: (radio.dj && radio.dj.nickname) || prev.author || '',
    playCount: Number(radio.playCount) || prev.playCount || 0,
    programCount: Number(radio.programCount) || prev.programCount || 0,
  })
}

const mapRadioCard = radio => {
  const playCount = Number(radio.playCount) || 0
  return {
    id: String(radio.id),
    name: radio.name || '',
    author: (radio.dj && radio.dj.nickname) || '',
    img: radio.picUrl || '',
    desc: radio.desc || '',
    play_count: playCount ? formatPlayCount(playCount) : undefined,
    total: Number(radio.programCount) || 0,
    source: 'wy_radio',
  }
}

const mapProgram = program => {
  const song = program.mainSong || {}
  const radio = program.radio || {}
  return {
    singer: (song.ar && song.ar.length ? formatSingerName(song.ar, 'name') : '') || (radio.dj && radio.dj.nickname) || radio.name || '',
    name: program.name || song.name || '',
    albumName: radio.name || '',
    albumId: radio.id,
    source: 'wy',
    interval: formatPlayTime((program.duration || 0) / 1000),
    songmid: song.id,
    img: program.coverUrl || (song.al && song.al.picUrl) || '',
    lrc: null,
    otherSource: null,
    types: [{ type: '128k', size: null }],
    _types: { '128k': { size: null } },
    typeUrl: {},
  }
}

const isRateLimited = (statusCode, body) => statusCode === 406 || statusCode === 429 || (body && (body.code === 406 || body.code === 429))
const rateLimitError = () => {
  const err = new Error('too many requests')
  err.rateLimited = true
  return err
}

// 串行 + 最小间隔：`播放全部` 会连续翻页，避免短时间打爆网易限流
let queue = Promise.resolve()
let lastAt = 0
const requestPrograms = (radioId, offset) => {
  const run = queue.then(() => {
    const wait = lastAt + MIN_INTERVAL - Date.now()
    const runRequest = () => {
      lastAt = Date.now()
      return eapiRequest('/api/dj/program/byradio', {
        radioId,
        limit: PAGE_SIZE,
        offset,
        asc: true,
      }, COOKIE).promise
    }
    return wait > 0 ? new Promise(resolve => setTimeout(resolve, wait)).then(runRequest) : runRequest()
  })
  queue = run.then(() => undefined, () => undefined)
  return run
}

export default {
  limit_list: 30,
  limit_song: PAGE_SIZE,
  successCode: 200,
  sortList: [],

  search(str, page = 1, limit = this.limit_list) {
    return eapiRequest('/api/cloudsearch/pc', {
      s: str,
      type: 1009, // 电台
      limit,
      total: true,
      offset: limit * (page - 1),
    }, COOKIE).promise.then(({ statusCode, body }) => {
      if (isRateLimited(statusCode, body)) throw rateLimitError()
      if (!body || body.code !== this.successCode || !body.result) throw new Error(`wy_radio search failed: ${body && body.code}`)
      const radios = body.result.djRadios || []
      for (const radio of radios) rememberRadio(radio)
      return {
        list: radios.map(mapRadioCard),
        // type=1009 实测固定最多返回 10 个电台（limit/offset 不生效），
        // total/limit 都取实际条数，避免 UI 出现点不动的“加载更多”
        limit: Math.max(limit, radios.length),
        total: radios.length,
        source: 'wy_radio',
      }
    })
  },

  getListDetail(rawId, page = 1, tryNum = 0) {
    const id = String(rawId == null ? '' : rawId).trim()
    if (!/^\d+$/.test(id)) return Promise.reject(new Error('wy_radio: bad radio id'))
    const currentPage = Math.max(1, Math.trunc(Number(page)) || 1)
    const offset = (currentPage - 1) * PAGE_SIZE
    return requestPrograms(id, offset).then(({ statusCode, body }) => {
      if (isRateLimited(statusCode, body)) throw rateLimitError()
      if (!body || body.code !== this.successCode || !Array.isArray(body.programs)) {
        if (tryNum < MAX_RETRY) {
          return new Promise(resolve => setTimeout(resolve, 800 * (tryNum + 1))).then(() => this.getListDetail(id, currentPage, tryNum + 1))
        }
        throw new Error(`wy_radio program list failed: ${body && body.code}`)
      }
      if (body.programs.length && body.programs[0].radio) rememberRadio(body.programs[0].radio)
      const programs = body.programs.filter(p => p && p.mainSong && p.mainSong.id)
      // more 缺失时以"是否满页"推断后续是否还有节目
      const hasMore = body.more === true || (body.more == null && programs.length >= PAGE_SIZE)
      // 服务端声明还有节目却返回空页：瞬态异常，重试而非当作终态收敛成"到底啦~"
      if (!programs.length && hasMore && tryNum < MAX_RETRY) {
        return new Promise(resolve => setTimeout(resolve, 800 * (tryNum + 1))).then(() => this.getListDetail(id, currentPage, tryNum + 1))
      }
      const meta = radioMeta.get(id) || {}
      const programCount = Number(meta.programCount) || 0
      let total
      if (programCount) {
        // programCount 已知时以它为准（权威总数，越界页不能抬高）
        total = programCount
      } else if (hasMore) {
        // 后面还有节目：total 至少保证下一页存在，且不低于已确立下界
        total = Math.max(radioTotal.get(id) || 0, offset + PAGE_SIZE + 1)
      } else {
        // 真正的末页：offset+本页条数 即权威总数
        total = offset + programs.length
      }
      if (radioTotal.size > 500) radioTotal.clear()
      radioTotal.set(id, total)
      return {
        list: programs.map(mapProgram),
        page: currentPage,
        limit: PAGE_SIZE,
        total,
        source: 'wy_radio',
        info: {
          name: meta.name || '',
          img: meta.img || '',
          desc: meta.desc || '',
          author: meta.author || '',
          play_count: meta.playCount ? formatPlayCount(meta.playCount) : '',
        },
      }
    })
  },

  getDetailPageUrl(rawId) {
    const id = String(rawId == null ? '' : rawId).trim()
    return `https://music.163.com/#/djradio?id=${encodeURIComponent(id)}`
  },
}
