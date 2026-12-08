#!/usr/bin/env node
// 通知：node heybox.mjs notify [--type 0|1|2|3|4] [--json]
import { pathToFileURL } from 'node:url'
import { heyboxId } from '../lib/auth.mjs'
import { HeyboxClient, HeyboxError } from '../lib/http.mjs'

const path = '/bbs/app/user/message'
const categories = {
  1: { list_type: '0' },
  2: { list_type: '1' },
  3: { list_type: '0' },
  4: { message_type: '16' },
}

function messages(data) {
  const result = data?.result
  const list = result?.messages ?? result?.list ?? result?.Lists ??
    result?.notices ?? result?.notice_list ?? data?.messages ?? result
  if (!Array.isArray(list) || list.some((entry) => !entry || typeof entry !== 'object' || Array.isArray(entry))) {
    throw new HeyboxError('无法识别小黑盒通知响应格式', 'protocol')
  }
  return list
}

function unreadCount(data) {
  const count = data?.message_unread_num ?? data?.result?.message_unread_num
  if ((typeof count === 'number' || (typeof count === 'string' && /^\d+$/.test(count))) &&
      Number.isSafeInteger(Number(count)) && Number(count) >= 0) return Number(count)
}

function line(value) {
  return String(value ?? '').replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').trim()
}

export async function runNotify(argv, client, print = console.log) {
  const index = argv.indexOf('--type')
  const type = index === -1 ? '0' : argv[index + 1]
  if (!['0', '1', '2', '3', '4'].includes(type)) throw new HeyboxError('--type 只支持 0、1、2、3、4', 'input')
  if (!client.loggedIn) throw new HeyboxError('通知需要登录：请先运行 heybox login', 'auth')

  const uid = heyboxId(client.cookies)
  const params = { offset: '0', limit: '20', no_more: 'false', ...(uid ? { heybox_id: uid } : {}) }
  const seen = new Set()
  const combined = []
  let data
  let count
  // 串行走原客户端；登录失效、验证码或限流时停止，不尝试下一类。
  for (const category of type === '0' ? ['1', '2', '4'] : [type]) {
    data = await client.get(path, { ...params, ...categories[category] })
    count ??= unreadCount(data)
    for (const entry of messages(data)) {
      if (type === '3' && String(entry.message_type) !== '4') continue
      const id = entry.message_id == null ? '' : String(entry.message_id)
      if (id && seen.has(id)) continue
      if (id) seen.add(id)
      combined.push(entry)
    }
  }
  if (type === '0' || type === '3') {
    combined.sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0))
    data = { status: 'ok', ...(count === undefined ? {} : { message_unread_num: count }), result: { messages: combined } }
  }
  if (argv.includes('--json')) {
    print(JSON.stringify(data, null, 2))
    return
  }
  const unread = count === undefined ? '' : ` · 未读 ${count}（服务端返回）`
  print(`\n通知 · ${combined.length} 条（type=${type}）${unread}\n`)
  for (const entry of combined) {
    const user = entry.user_a ?? entry.user ?? {}
    const who = line(user.nickname ?? user.username) || '系统'
    const what = line(entry.comment_a_text ?? entry.comment_text ?? entry.text ?? entry.title).slice(0, 80)
    const marker = entry.state === 0 || entry.state === '0' ? '[未读] ' : ''
    print(`• ${marker}${who}${what ? `：${what}` : ''}`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await runNotify(process.argv.slice(2), new HeyboxClient())
  } catch (err) {
    console.error(`✗ ${err.message}`)
    process.exitCode = 1
  }
}
