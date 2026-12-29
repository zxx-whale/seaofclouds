// 主进程与渲染层共用同一个 API 类型，避免两份声明逐渐分叉。
export type { KnowledgeMarksApi, SeaOfCloudsApi } from '../../preload/api'
