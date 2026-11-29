import musicSearch from './musicSearch'
import songList from './songList'

// 仅搜索源：条目 source 标 'wy'，播放/歌词/封面由现有 wy 适配器接管。
// songList 让"网易电台"出现在搜索页歌单 Tab：搜索只返回电台卡片，节目点开后才懒加载。
const wy_radio = {
  musicSearch,
  songList,
}

export default wy_radio
