import assert from 'node:assert/strict'
import { runNotify } from './commands/notify.mjs'

const msg = (id, fields = {}) => ({ message_id: id, user_a: { nickname: '示例用户' }, ...fields })
const payloads = [
  { status: 'ok', message_unread_num: 2, result: { messages: [msg('1', { comment_a_text: '回复', state: 0, timestamp: '100' })] } },
  { status: 'ok', message_unread_num: 2, result: { messages: [msg('2', { text: '点赞', state: 1, timestamp: '300' })] } },
  { status: 'ok', result: { messages: [msg('1'), msg('3', { text: '@我', timestamp: '200' })] } },
]
function setup(replies = payloads, loggedIn = true) {
  const calls = []
  const output = []
  const client = {
    loggedIn,
    cookies: { heybox_id: '101' },
    async get(path, params) {
      calls.push([path, params])
      const next = replies[calls.length - 1]
      if (next instanceof Error) throw next
      return next
    },
  }
  return { calls, output, run: (...args) => runNotify(args, client, (line) => output.push(line)) }
}

{
  const t = setup()
  await t.run('--json')
  assert.deepEqual(t.calls, [
    ['/bbs/app/user/message', { heybox_id: '101', offset: '0', limit: '20', no_more: 'false', list_type: '0' }],
    ['/bbs/app/user/message', { heybox_id: '101', offset: '0', limit: '20', no_more: 'false', list_type: '1' }],
    ['/bbs/app/user/message', { heybox_id: '101', offset: '0', limit: '20', no_more: 'false', message_type: '16' }],
  ])
  const data = JSON.parse(t.output.join('\n'))
  assert.equal(data.status, 'ok')
  assert.deepEqual(data.result.messages.map(m => m.message_id), ['2', '3', '1'])
  assert.equal(data.message_unread_num, 2)
}
{
  const t = setup([payloads[0]])
  await t.run('--type', '1', '--json')
  assert.deepEqual(JSON.parse(t.output[0]), payloads[0], 'single category JSON is the API payload')
}
{
  const t = setup([payloads[1]])
  await t.run('--type', '2')
  assert.equal(t.calls[0][1].list_type, '1')
  assert.match(t.output.join('\n'), /示例用户：点赞/)
}
{
  const t = setup([payloads[2]])
  await t.run('--type', '4')
  assert.equal(t.calls[0][1].message_type, '16')
}
{
  const t = setup([payloads[0]])
  await t.run('--type', '1')
  assert.match(t.output.join('\n'), /未读 2/)
  assert.match(t.output.join('\n'), /\[未读\] 示例用户：回复/)
}
{
  const t = setup([{ status: 'ok', result: [] }])
  await t.run('--type', '2')
  assert.match(t.output.join('\n'), /0 条/)
}
{
  const t = setup([{ status: 'ok', result: { messages: [msg('4', { message_type: 4 }), msg('5', { message_type: 2 })] } }])
  await t.run('--type', '3', '--json')
  assert.equal(t.calls[0][1].list_type, '0')
  assert.deepEqual(JSON.parse(t.output[0]).result.messages.map(m => m.message_id), ['4'])
}
for (const args of [['--type', '9'], ['--type', '--json']]) {
  const t = setup()
  await assert.rejects(t.run(...args), /关注|type/)
  assert.equal(t.calls.length, 0)
}
{
  const t = setup([], false)
  await assert.rejects(t.run('--json'), /登录/)
  assert.equal(t.calls.length, 0)
}
for (const code of ['auth', 'captcha', 'rate_limit']) {
  const error = Object.assign(new Error(code), { code })
  const t = setup([error])
  await assert.rejects(t.run('--json'), (err) => err === error)
  assert.equal(t.calls.length, 1, 'stop on rejected request')
  assert.equal(t.output.length, 0)
}
{
  const t = setup([{ status: 'ok', result: { unknown: [] } }])
  await assert.rejects(t.run('--type', '1', '--json'), /通知.*格式/)
  assert.equal(t.output.length, 0)
}
console.log('通知测试通过')
