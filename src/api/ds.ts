/**
 * 米哈游 DS(数据签名)算法:Gen1 / Gen2
 * DS = "{t},{r},{md5hex}"
 *  - Gen1: md5(salt={salt}&t={t}&r={r}),r 为 6 位随机小写字母数字
 *  - Gen2: 追加 &b={body}&q={query},r 为 100000-200000 随机数(100000 特判 642367)
 * 易错点:
 *  1. Gen2 的 "&b=" "&q=" 段不可省略:body 为空时用 "{}"(PROD 盐);GET 无 query 时 q 为空串
 *  2. Gen2 的 q:query 按 & 拆段字典序排序后重拼
 * 依据: docs/plans/2026_10_20__001__phase1__development_plan.md §6.1
 */
import { md5 } from 'js-md5'
import { salt as saltOf, type SaltName } from './constants'

const LOWER_ALNUM = 'abcdefghijklmnopqrstuvwxyz0123456789'

/** Gen1 的 r:6 位随机小写字母数字 */
function randomR1(): string {
  let r = ''
  for (let i = 0; i < 6; i++) {
    r += LOWER_ALNUM[Math.floor(Math.random() * LOWER_ALNUM.length)]
  }
  return r
}

/** Gen2 的 r:100000-200000 随机数,100000 特判为 642367 */
function randomR2(): number {
  const r = 100000 + Math.floor(Math.random() * 100001)
  return r === 100000 ? 642367 : r
}

/** 把 query 按 & 拆段字典序排序后重拼 */
export function sortQuery(query: string): string {
  if (!query) return ''
  return query.split('&').sort().join('&')
}

/** Gen1 签名(签到 / action_ticket 等,client_type=2/4 类接口) */
export function dsGen1(name: SaltName, t: number = Math.floor(Date.now() / 1000), r: string = randomR1()): string {
  const c = md5(`salt=${saltOf(name)}&t=${t}&r=${r}`)
  return `${t},${r},${c}`
}

/** Gen2 签名(便笺 / Passport 换票等,client_type=5 类接口) */
export function dsGen2(
  name: SaltName,
  body: string,
  query: string,
  t: number = Math.floor(Date.now() / 1000),
  r: number | string = randomR2()
): string {
  // 空 body 的默认值按盐区分:PROD 用 "{}",其余盐(如 X4 的 GET)用空串(Snap.Hutao DataSignOptions);
  // Passport 族 r 为 6 位字母数字(includeChars),经参数传入
  const b = body === '' ? (name === 'PROD' ? '{}' : '') : body
  const q = sortQuery(query)
  const c = md5(`salt=${saltOf(name)}&t=${t}&r=${r}&b=${b}&q=${q}`)
  return `${t},${r},${c}`
}

/**
 * 自测:以当前生效盐值现算期望摘要(独立调用 md5 而非复用被测函数),与实现输出比对。
 * 盐值被配置文件覆盖时同样自洽;DEV 启动时执行(main.ts)。
 */
export function dsSelfTest(): string[] {
  const failures: string[] = []
  const check = (name: string, actual: string, expectedDigest: string, full: string) => {
    const want = `${full},${expectedDigest}`
    if (actual !== want) failures.push(`${name}: got ${actual}, want ${want}`)
  }

  const t = 1700000000
  const gen1 = dsGen1('K2', t, 'abc123')
  check('gen1', gen1, md5(`salt=${saltOf('K2')}&t=${t}&r=abc123`), `${t},abc123`)

  const gen2Empty = dsGen2('PROD', '', '', t, 123456)
  check('gen2-empty', gen2Empty, md5(`salt=${saltOf('PROD')}&t=${t}&r=123456&b={}&q=`), `${t},123456`)

  const gen2Sorted = dsGen2('X4', '{"act_id":"x"}', 'server=cn_gf01&role_id=100', t, 200000)
  check(
    'gen2-sorted',
    gen2Sorted,
    md5(`salt=${saltOf('X4')}&t=${t}&r=200000&b={"act_id":"x"}&q=role_id=100&server=cn_gf01`),
    `${t},200000`
  )
  return failures
}
