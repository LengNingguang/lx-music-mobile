import { httpFetch } from '../../request'

// bili 字幕走弹幕端点 /x/v2/dm/view（匿名可用，不同于登录墙的 /x/player/wbi/v2）
const BILI_H = {
  Referer: 'https://www.bilibili.com/',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
}

const toLrcTime = (sec) => {
  const s = Number(sec) || 0
  const m = Math.floor(s / 60)
  return `[${String(m).padStart(2, '0')}:${(s - m * 60).toFixed(2).padStart(5, '0')}]`
}

// bili CC 字幕为滚动式逐句重复，去掉连续完全重复行
const bodyToLrc = (body) => {
  const lines = []
  let prev = null
  for (const b of (body || [])) {
    const text = String((b && b.content) || '').trim()
    if (!text || text === prev) continue
    lines.push(`${toLrcTime(b.from)}${text}`)
    prev = text
  }
  return lines.join('\n')
}

const normUrl = (u) => {
  if (!u) return ''
  if (u.startsWith('//')) u = 'https:' + u
  return u.replace(/^http:\/\//i, 'https://')
}

// 选轨：优先中文（zh-CN/zh-Hant/ai-zh），否则首条
const pickTrack = subtitles => subtitles.find(s => /zh/i.test(s.lan || '')) || subtitles[0]

export default (songmid) => {
  const requestObj = {}
  requestObj.promise = (async() => {
    const bvid = songmid
    if (!bvid || !/^BV/i.test(String(bvid))) throw new Error('bili lyric: no bvid')
    const { body: vb } = await httpFetch(`https://api.bilibili.com/x/web-interface/view?bvid=${bvid}`, { headers: BILI_H, timeout: 12000 }).promise
    const aid = vb && vb.data && vb.data.aid
    const cid = vb && vb.data && vb.data.cid
    if (!aid || !cid) throw new Error('bili lyric: no aid/cid')
    const { body: dm } = await httpFetch(`https://api.bilibili.com/x/v2/dm/view?aid=${aid}&oid=${cid}&type=1`, { headers: BILI_H, timeout: 12000 }).promise
    const subtitles = (dm && dm.data && dm.data.subtitle && dm.data.subtitle.subtitles) || []
    const track = subtitles.length ? pickTrack(subtitles) : null
    const url = track && normUrl(track.subtitle_url)
    if (!url) throw new Error('bili lyric: no subtitle')
    const { body: sj } = await httpFetch(url, { headers: BILI_H, timeout: 12000 }).promise
    const lyric = bodyToLrc(sj && sj.body)
    if (!lyric) throw new Error('bili lyric: empty')
    return { lyric, tlyric: '', rlyric: '', lxlyric: '' }
  })()
  return requestObj
}
