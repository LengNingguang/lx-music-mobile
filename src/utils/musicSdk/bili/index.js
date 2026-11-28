import { apis } from '../api-source'
import musicSearch from './musicSearch'

const bili = {
  musicSearch,
  getMusicUrl(songInfo, type) {
    return apis('bili').getMusicUrl(songInfo, type)
  },
  getPic(songInfo) {
    return Promise.resolve(songInfo.meta.picUrl || '')
  },
  getMusicDetailPageUrl(songInfo) {
    return `https://www.bilibili.com/video/${songInfo.songmid}`
  },
}

export default bili
