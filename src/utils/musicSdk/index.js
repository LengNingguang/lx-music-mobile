import kw from './kw'
import kg from './kg'
import tx from './tx'
import wy from './wy'
import wy_radio from './wy_radio'
import bili from './bili'
import mg from './mg'
// import bd from './bd'
import xm from './xm'
import { supportQuality } from './api-source'
import { versionChars } from './versionChars'
import { applySearchGuard } from './searchGuard'


const sources = {
  sources: [
    {
      name: '酷我音乐',
      id: 'kw',
    },
    {
      name: '酷狗音乐',
      id: 'kg',
    },
    {
      name: 'QQ音乐',
      id: 'tx',
    },
    {
      name: '网易音乐',
      id: 'wy',
    },
    {
      name: '网易电台',
      id: 'wy_radio',
    },
    {
      name: '哔哩哔哩',
      id: 'bili',
    },
    {
      name: '咪咕音乐',
      id: 'mg',
    },
    // {
    //   name: '百度音乐',
    //   id: 'bd',
    // },
  ],
  kw,
  kg,
  tx,
  wy,
  // Search-first sources: typed as platform modules so the musicSdk[source] union
  // keeps getLyric/leaderboard/songList/hotSearch; runtime capability gating
  // (optional chains in the stores) still skips what they do not implement.
  wy_radio: /** @type {typeof wy} */ (/** @type {unknown} */ (wy_radio)),
  bili: /** @type {typeof wy} */ (/** @type {unknown} */ (bili)),
  mg,
  // bd,
  xm,
}
applySearchGuard(sources)
export default {
  ...sources,
  supportQuality,
}

export const init = () => {
  const tasks = []
  for (let source of sources.sources) {
    let sm = sources[source.id]
    sm && sm.init && tasks.push(sm.init())
  }
  return Promise.all(tasks)
}


export const searchMusic = async({ name, singer, source: s, limit = 25 }) => {
  const trimStr = str => typeof str == 'string' ? str.trim() : str
  const musicName = trimStr(name)
  const tasks = []
  const excludeSource = ['xm']
  for (const source of sources.sources) {
    if (!sources[source.id].musicSearch || source.id == s || excludeSource.includes(source.id)) continue
    tasks.push(sources[source.id].musicSearch.search(`${musicName} ${singer || ''}`.trim(), 1, limit).catch(_ => null))
  }
  return (await Promise.all(tasks)).filter(s => s)
}

export const findMusic = async(musicInfo) => {
  const { name, singer, albumName, interval, source: s } = musicInfo

  const lists = await searchMusic({ name, singer, source: s, limit: 25 })

  const singersRxp = /、|&|;|；|\/|,|，|\|/
  const sortSingle = singer => singersRxp.test(singer)
    ? singer.split(singersRxp).sort((a, b) => a.localeCompare(b)).join('、')
    : (singer || '')
  const sortMusic = (arr, callback) => {
    const tempResult = []
    for (let i = arr.length - 1; i > -1; i--) {
      const item = arr[i]
      if (callback(item)) {
        delete item.fSinger
        delete item.fMusicName
        delete item.fAlbumName
        delete item.fInterval
        tempResult.push(item)
        arr.splice(i, 1)
      }
    }
    tempResult.reverse()
    return tempResult
  }
  const getIntv = (interval) => {
    if (!interval) return 0
    // if (musicInfo._interval) return musicInfo._interval
    let intvArr = interval.split(':')
    let intv = 0
    let unit = 1
    while (intvArr.length) {
      intv += parseInt(intvArr.pop()) * unit
      unit *= 60
    }
    return intv
  }
  const trimStr = str => typeof str == 'string' ? str.trim() : (str || '')
  const filterStr = str => typeof str == 'string' ? str.replace(/\s|'|\.|,|，|&|"|、|\(|\)|（|）|`|~|-|<|>|\||\/|\]|\[|!|！/g, '') : String(str || '')
  const fMusicName = filterStr(name).toLowerCase()
  const fSinger = filterStr(sortSingle(singer)).toLowerCase()
  const fAlbumName = filterStr(albumName).toLowerCase()
  const fInterval = getIntv(interval)
  const isEqualsInterval = (intv) => {
    // 两侧时长均已知才严格 ±5；原曲已知而候选缺失（疑似片段翻唱）拒，杜绝旧 || 兜底差 0 的 fail-open；
    // 原曲时长未知时无法校验，放行交由名字/歌手/专辑判别
    if (fInterval && intv) return Math.abs(fInterval - intv) <= 5
    if (fInterval && !intv) return false
    return true
  }
  const isEqualsVersionMusicNameChar = (name) => {
    for (const char of versionChars) {
      if (name.includes(char) != fMusicName.includes(char)) return false
    }
    return true
  }
  const isIncludesName = (name) => (fMusicName.includes(name) || name.includes(fMusicName)) && isEqualsVersionMusicNameChar(name)
  const isIncludesSinger = (singer) => fSinger ? (fSinger.includes(singer) || singer.includes(fSinger)) : true
  const isEqualsAlbum = (album) => fAlbumName ? fAlbumName == album : true
  // 版本标记（翻唱/现场/混音/伴奏/前奏/八音盒等）：原版无标记而候选有标记时重罚，避免换源选到翻唱/前奏录音
  const hasVersionMark = str => versionChars.some(c => str.includes(c))
  const origMark = hasVersionMark(String(name).toLowerCase()) || hasVersionMark(String(albumName).toLowerCase())

  const result = lists.map(source => {
    let best = null
    let bestScore = -Infinity
    for (const item of source.list) {
      item.name = trimStr(item.name)
      item.singer = trimStr(item.singer)
      item.fSinger = filterStr(sortSingle(item.singer).toLowerCase())
      item.fMusicName = filterStr(String(item.name ?? '').toLowerCase())
      item.fAlbumName = filterStr(String(item.albumName ?? '').toLowerCase())
      item.fInterval = getIntv(item.interval)
      if (!isEqualsInterval(item.fInterval)) {
        item.name = null
        continue
      }
      const nameExact = item.fMusicName == fMusicName
      const singerInc = isIncludesSinger(item.fSinger)
      const singerExact = item.fSinger == fSinger
      // 歌手必须匹配（精确或模糊包含），名字精确或包含——防翻唱（不同歌手）与无关音频
      if (!singerInc && !singerExact) continue
      if (!nameExact && !isIncludesName(item.fMusicName)) continue
      let score = 0
      if (nameExact) score += 4
      if (singerExact) score += 2
      if (isEqualsAlbum(item.fAlbumName)) score += 3
      if (item.fInterval == fInterval) score += 2
      const candMark = hasVersionMark(String(item.name).toLowerCase()) || hasVersionMark(String(item.albumName).toLowerCase())
      if (candMark && !origMark) score -= 6
      if (score > bestScore) {
        bestScore = score
        best = item
      }
    }
    return best
  }).filter(s => s)
  const newResult = []
  if (result.length) {
    newResult.push(...sortMusic(result, item => item.fSinger == fSinger && item.fMusicName == fMusicName && item.interval == interval))
    newResult.push(...sortMusic(result, item => item.fMusicName == fMusicName && item.fSinger == fSinger && item.fAlbumName == fAlbumName))
    newResult.push(...sortMusic(result, item => item.fSinger == fSinger && item.fMusicName == fMusicName))
    newResult.push(...sortMusic(result, item => item.fMusicName == fMusicName && item.interval == interval))
    newResult.push(...sortMusic(result, item => item.fSinger == fSinger && item.interval == interval))
    newResult.push(...sortMusic(result, item => item.interval == interval))
    newResult.push(...sortMusic(result, item => item.fMusicName == fMusicName))
    newResult.push(...sortMusic(result, item => item.fSinger == fSinger))
    newResult.push(...sortMusic(result, item => item.fAlbumName == fAlbumName))
    for (const item of result) {
      delete item.fSinger
      delete item.fMusicName
      delete item.fAlbumName
      delete item.fInterval
    }
    newResult.push(...result)
  }
  // console.log(newResult)
  return newResult
}
