/**
 * CMS 内容语言选项。
 *
 * 语言清单以站点配置 `site_profiles.config.i18n` 为唯一数据源（后端校验与 C 端路由同源）：
 * - `i18n.enabled` 多语言总闸：false 时站点只保留默认语言（单语模式）
 * - `i18n.locales` 逐语言开关：勾选哪些就生效哪些
 *
 * 下方 `contentLocaleOptions` 只是"已知语言的展示名映射"（label / 简写），
 * 不再当作可用语言清单使用；下拉请走 `buildContentLocaleSelectOptions(i18n)`。
 */
export interface ContentLocaleOption {
  label: string;
  value: string;
  /** 列表 Tag 展示的简写 */
  short: string;
}

/** 站点 i18n 配置的最小结构（site_profiles.config.i18n） */
export interface SiteI18nConfig {
  enabled?: boolean;
  defaultLocale?: string;
  locales?: string[];
}

/** 已知语言的展示名（未知语言码回退大写语言码） */
export const contentLocaleOptions: ContentLocaleOption[] = [
  { label: 'English', value: 'en', short: 'EN' },
  { label: '中文', value: 'zh', short: '中文' },
  { label: 'العربية', value: 'ar', short: 'AR' },
  { label: 'Deutsch', value: 'de', short: 'DE' },
  { label: 'Français', value: 'fr', short: 'FR' }
];

/** 下拉组件用选项（仅 label/value）；静态全集，仅用于无站点配置场景 */
export const contentLocaleSelectOptions = contentLocaleOptions.map(({ label, value }) => ({ label, value }));

/**
 * 按站点配置派生**生效**语言码列表。
 *
 * - 总闸关闭 → 仅默认语言
 * - 总闸打开 → 勾选清单（默认语言缺失时补在最前）
 */
export function resolveActiveLocales(i18n?: SiteI18nConfig | null): string[] {
  const enabled = i18n?.enabled !== false;
  const defaultLocale = String(i18n?.defaultLocale || 'en')
    .trim()
    .toLowerCase();
  const list: string[] = [];
  for (const item of i18n?.locales ?? []) {
    const code = String(item ?? '')
      .trim()
      .toLowerCase();
    if (code && !list.includes(code)) list.push(code);
  }
  const base = list.length > 0 ? list : [defaultLocale];
  if (!enabled) return [defaultLocale];
  return base.includes(defaultLocale) ? base : [defaultLocale, ...base];
}

/** 按站点配置派生下拉选项（label 取已知语言展示名，未知语言码用大写） */
export function buildContentLocaleSelectOptions(i18n?: SiteI18nConfig | null): { label: string; value: string }[] {
  return resolveActiveLocales(i18n).map(code => ({
    label: contentLocaleOptions.find(item => item.value === code)?.label ?? code.toUpperCase(),
    value: code
  }));
}

/** 语言码 -> 列表简写，未知语言回退大写语言码 */
export function contentLocaleShort(locale?: string | null): string {
  const code = String(locale ?? '').toLowerCase();
  return contentLocaleOptions.find(item => item.value === code)?.short ?? (code ? code.toUpperCase() : '-');
}

/**
 * C 端 URL 语言码 -> 商品多语言字段（name_translations / seo_translations 等）的翻译 key。
 *
 * 与 C 端 `portal-web/app/pages/products/[slug].vue` 的 locale 映射保持同源：
 * 站点路由用 `zh`，后端商品翻译键为 `zh-cn`，两侧必须一致，否则后台写入的译文前台读不到。
 */
const BACKEND_LOCALE_KEY: Record<string, string> = {
  zh: 'zh-cn',
  'zh-cn': 'zh-cn',
  'zh-tw': 'zh-tw'
};

/** 站点语言码归一为后端翻译 key（未知语言原样返回小写码） */
export function toBackendLocaleKey(locale?: string | null): string {
  const code = String(locale ?? '')
    .trim()
    .toLowerCase();
  if (!code) return 'en';
  return BACKEND_LOCALE_KEY[code] ?? code;
}

/**
 * 基准语言：站点默认语言的翻译 key。
 *
 * 商品主列（name / description / detail_blocks / seo_*）存的就是基准语言内容，
 * 其余语言一律写 `*_translations[key]`；基准语言不可硬编码（历史实现硬编码 zh-cn，
 * 导致主列实为英文时中文面板显示英文名并可能覆盖主列）。
 */
export function resolveBaseLocale(i18n?: SiteI18nConfig | null): string {
  return toBackendLocaleKey(i18n?.defaultLocale || 'en');
}

/**
 * 商品编辑页的语言选项：站点生效语言派生（value 为后端翻译 key，默认语言排首位）。
 *
 * includeAll=true 时追加其余已知语言，保留"提前补齐未上线语言译文"的编辑能力
 * （站点关闭 de/fr 后仍可先写好译文，开启即生效）；调用方仍可按存量译文补全历史语言键。
 */
export function buildProductLocaleOptions(
  i18n?: SiteI18nConfig | null,
  options?: { includeAll?: boolean }
): { label: string; value: string }[] {
  const base = resolveBaseLocale(i18n);
  const codes: string[] = [];
  const push = (key: string) => {
    if (key && !codes.includes(key)) codes.push(key);
  };
  push(base);
  for (const locale of resolveActiveLocales(i18n)) {
    push(toBackendLocaleKey(locale));
  }
  if (options?.includeAll) {
    for (const item of contentLocaleOptions) {
      push(toBackendLocaleKey(item.value));
    }
  }
  return codes.map(key => ({
    label: contentLocaleOptions.find(item => toBackendLocaleKey(item.value) === key)?.label ?? key.toUpperCase(),
    value: key
  }));
}
