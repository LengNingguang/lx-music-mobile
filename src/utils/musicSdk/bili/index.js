import { apis } from '../api-source'
import musicSearch from './musicSearch'
import getLyric from './lyric'

const bili = {
  musicSearch,
  getMusicUrl(songInfo, type) {
    return apis('bili').getMusicUrl(songInfo, type)
  },
  getLyric(songInfo) {
    return getLyric(songInfo.songmid)
  },
  getPic(songInfo) {
    return Promise.resolve(songInfo.meta.picUrl || '')
  },
  getMusicDetailPageUrl(songInfo) {
    return `https://www.bilibili.com/video/${songInfo.songmid}`
  },
}

export default bili
