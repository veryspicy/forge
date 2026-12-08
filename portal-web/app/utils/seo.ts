// Forge — SEO 文本工具
// 商品 seo_title 历史数据存在 70+ 字符的超长值，搜索结果页会被截断并降低可读性；
// 这里只做展示层收敛（不动库内原文），按词边界裁剪到建议长度。

/** 站点标题后缀（app.vue 的 titleTemplate 统一追加） */
export const SEO_TITLE_SUFFIX = ' | Forge Shop'

/** Google 搜索结果标题建议上限（字符数，含站点标题后缀） */
export const SEO_TITLE_MAX = 60

/** 描述建议上限（字符数） */
export const SEO_DESCRIPTION_MAX = 160

/**
 * 按词边界把文本裁剪到 max 个字符以内。
 * 无合适空格时按字符硬裁，末位不留标点与空格。
 */
export function clampSeoText(text: string | undefined | null, max: number): string {
  const raw = (text || '').trim().replace(/\s+/g, ' ')
  if (!raw || raw.length <= max) return raw
  const slice = raw.slice(0, max)
  const lastSpace = slice.lastIndexOf(' ')
  // 至少保留 60% 内容，避免词边界搜索把标题砍得过短
  const base = lastSpace > max * 0.6 ? slice.slice(0, lastSpace) : slice
  return base.replace(/[\s,;:.\-|·、，。；：]+$/, '')
}

/** 商品标题收敛：空值回退到商品名；主标题需为站点后缀留出预算，保证整条 title ≤ SEO_TITLE_MAX */
export function clampSeoTitle(title: string | undefined | null): string {
  return clampSeoText(title, SEO_TITLE_MAX - SEO_TITLE_SUFFIX.length)
}

/** 商品描述收敛 */
export function clampSeoDescription(description: string | undefined | null): string {
  return clampSeoText(description, SEO_DESCRIPTION_MAX)
}
