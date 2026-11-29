import { apis } from '../api-source'
import musicSearch from './musicSearch'
import songList from './songList'
import getLyric from './lyric'

const bili = {
  musicSearch,
  songList,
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
    return `https://www.bilibili.com/video/${String(songInfo.songmid || '').split('_')[0]}`
  },
}

export default bili
