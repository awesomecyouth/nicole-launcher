/**
 * 米哈游 passport 接口:扫码登录(国服)与 token 派生
 * 依据: docs/plans/2026_10_20__001__phase1__development_plan.md §5.2/§6.3
 * 行为参考: Snap.Hutao Remastered HoyoPlayPassportClient / PassportClient
 *
 * 2026-11 重构:旧 getLTokenBySToken/getCookieAccountInfoBySToken 已被米哈游
 * 封死(-464 版本门槛),国服派生迁移到统一换票接口 ma-cn-session/app/exchange
 * (dst_token_type: 2=LToken / 4=CookieToken);DS 为 Gen2 + Passport 盐 +
 * 6 位字母数字 r;body 需做 <> & = ' 的小写 \u 转义(签名与发送字节一致)。
 */
import { dsGen2 } from './ds'
import { values } from './constants'
import { cookieHeader, hypHeaders, type CookieCredential } from './headers'
import { miHoYoRequest } from './http'

const CN_PASSPORT = 'https://passport-api.mihoyo.com'
const OS_ACCOUNT = 'https://api-account-os.hoyoverse.com'

/** 米游社 passport app_id / SDK 版本(Snap.Hutao Remastered XRpcPassport 配置族) */
const PASSPORT_APP_ID = 'bll8iq97cem8'
const PASSPORT_SDK_VERSION = '2.44.0'

/** 6 位随机小写字母数字(Passport 换票 DS 的 r 形态,includeChars) */
function randomRChars(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
  let r = ''
  for (let i = 0; i < 6; i++) r += chars[Math.floor(Math.random() * chars.length)]
  return r
}

/** exchange body 的 <> & = ' 小写 \u 转义(与 Snap.Hutao SerializeBody 一致) */
function passportEscape(json: string): string {
  return json
    .split('<')
    .join('\\u003c')
    .split('>')
    .join('\\u003e')
    .split('&')
    .join('\\u0026')
    .split('=')
    .join('\\u003d')
    .split("'")
    .join('\\u0027')
}

/** Passport 盐(Gen2 + includeChars)签名 */
function passportDs(body: string): string {
  return dsGen2('PASSPORT', body, '', Math.floor(Date.now() / 1000), randomRChars())
}

/** exchange 响应 */
interface ExchangeResult {
  token?: { token?: string; token_type?: number | string }
  user_info?: { aid?: number | string; uid?: number | string }
}

/**
 * 国服统一换票:stoken → LToken / CookieToken
 * dst: 2=LToken / 4=CookieToken(Snap.Hutao PassportTokenExchange.TokenKind)
 *
 * 请求形状(与 Snap.Hutao Remastered 逐项对齐,-3005 缺头即此因):
 * - 不带 Cookie(stoken 在 body 的 src_token 中,发 Cookie 反而不符)
 * - 完整米游社 app 头族:app_id、app_version、client_type=2、device_id、
 *   device_name、game_biz,外加 passport sdk 头(sdk_version、account_version)
 *   与 Mobile UA、sys_version、lifecycle_id
 */
async function exchangeToken(
  cred: CookieCredential,
  mid: string,
  dst: 2 | 4,
  deviceId: string,
  fingerprint?: string
): Promise<string> {
  const body = passportEscape(
    JSON.stringify({
      dst_token_type: dst,
      src_token: { token: cred.stoken, token_type: 1 },
      mid,
    })
  )

  const headers: Record<string, string> = {
    'User-Agent': `Mozilla/5.0 (Linux; Android 12) Mobile miHoYoBBS/${values.bbsAppVersion}`,
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'x-rpc-app_id': PASSPORT_APP_ID,
    'x-rpc-app_version': values.bbsAppVersion,
    'x-rpc-client_type': '2',
    'x-rpc-device_id': deviceId,
    'x-rpc-device_name': '',
    'x-rpc-game_biz': 'bbs_cn',
    'x-rpc-sdk_version': PASSPORT_SDK_VERSION,
    'x-rpc-account_version': PASSPORT_SDK_VERSION,
    'x-rpc-sys_version': '12',
    'x-rpc-lifecycle_id': crypto.randomUUID(),
    DS: passportDs(body),
  }
  if (fingerprint) headers['x-rpc-device_fp'] = encodeURIComponent(fingerprint)

  const raw = await miHoYoRequest<ExchangeResult>({
    method: 'POST',
    url: `${CN_PASSPORT}/account/ma-cn-session/app/exchange`,
    headers,
    data: body,
  })

  const value = raw.token?.token
  if (!value) throw new Error('换票响应缺少 token')
  // token_type 允许字符串形态;aid/uid 与账号一致(宽松校验,字段缺失不阻断)
  const kind = Number(raw.token?.token_type ?? dst)
  if (kind !== dst) throw new Error(`换票 token_type 不符:${kind}(期望 ${dst})`)
  return value
}

export interface QrLogin {
  /** 二维码内容(米游社 App 扫描) */
  url: string
  ticket: string
}

/** 扫码状态(token_type==1 的 token 即 stoken v2) */
export interface QrLoginStatus {
  status: string
  tokens?: { tokenType: number; token: string }[]
  userInfo?: { aid: string; mid: string }
}

/** 创建扫码登录二维码(仅国服,HYP 头,无 DS) */
export function createQrLogin(hypDeviceId: string): Promise<QrLogin> {
  return miHoYoRequest<QrLogin>({
    method: 'POST',
    url: `${CN_PASSPORT}/account/ma-cn-passport/app/createQRLogin`,
    headers: hypHeaders(false, hypDeviceId),
    data: {},
  })
}

/** 轮询扫码状态;retcode -3501 表示已过期,需重建二维码 */
export async function queryQrLoginStatus(hypDeviceId: string, ticket: string): Promise<QrLoginStatus> {
  const raw = await miHoYoRequest<{
    status: string
    tokens?: { token_type: number; token: string }[]
    user_info?: { aid: string; mid: string }
  }>({
    method: 'POST',
    url: `${CN_PASSPORT}/account/ma-cn-passport/app/queryQRLoginStatus`,
    headers: hypHeaders(false, hypDeviceId),
    data: { ticket },
  })
  return {
    status: raw.status,
    tokens: raw.tokens?.map((t) => ({ tokenType: t.token_type, token: t.token })),
    userInfo: raw.user_info ? { aid: raw.user_info.aid, mid: raw.user_info.mid } : undefined,
  }
}

/** stoken → cookie_token(国服走 exchange;国际服维持 POST body 旧接口) */
export async function getCookieTokenBySToken(
  cred: CookieCredential,
  isOversea: boolean,
  deviceId: string,
  mid: string,
  fingerprint?: string
): Promise<{ uid: string; cookieToken: string }> {
  if (isOversea) {
    const raw = await miHoYoRequest<{ uid: string; cookie_token: string }>({
      method: 'POST',
      url: `${OS_ACCOUNT}/account/auth/api/getCookieAccountInfoBySToken`,
      headers: { Cookie: cookieHeader(cred, 'SToken') },
      data: { stoken: cred.stoken, uid: cred.stuid },
    })
    return { uid: raw.uid, cookieToken: raw.cookie_token }
  }
  const cookieToken = await exchangeToken(cred, mid, 4, deviceId, fingerprint)
  return { uid: cred.stuid ?? '', cookieToken }
}

/** stoken → ltoken(国服走 exchange;国际服维持 POST body 旧接口) */
export async function getLTokenBySToken(
  cred: CookieCredential,
  isOversea: boolean,
  deviceId: string,
  mid: string,
  fingerprint?: string
): Promise<string> {
  if (isOversea) {
    const raw = await miHoYoRequest<{ ltoken: string }>({
      method: 'POST',
      url: `${OS_ACCOUNT}/account/auth/api/getLTokenBySToken`,
      headers: { Cookie: cookieHeader(cred, 'SToken') },
      data: { stoken: cred.stoken, uid: cred.stuid },
    })
    return raw.ltoken
  }
  return exchangeToken(cred, mid, 2, deviceId, fingerprint)
}

/** 解析整段 Cookie 文本为根凭据(要求 stuid+mid+stoken 三键齐全) */
export function parseCookieCredential(text: string): { stuid: string; stoken: string; mid: string } {
  const map: Record<string, string> = {}
  for (const seg of text.split(';')) {
    const eq = seg.indexOf('=')
    if (eq < 0) continue
    const key = seg.slice(0, eq).trim()
    const value = seg.slice(eq + 1).trim()
    if (key) map[key] = value
  }
  const { stuid, mid, stoken } = map
  if (!stuid || !mid || !stoken) {
    throw new Error('Cookie 缺少必需字段:需同时包含 stuid、mid、stoken')
  }
  return { stuid, stoken, mid }
}
