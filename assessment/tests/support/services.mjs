// Stand-ins for the AI grader and the mail server, so browser tests are repeatable and send nothing outside.
import { createServer as createHttp } from 'node:http'
import { createServer as createTcp } from 'node:net'

const graderPort = Number(process.env.TEST_GRADER_PORT)
const smtpPort = Number(process.env.TEST_SMTP_PORT)
const messages = []

createHttp((request, response) => {
  let body = ''
  request.on('data', chunk => { body += chunk }).on('end', () => {
    response.setHeader('Content-Type', 'application/json')
    if (request.url === '/messages') return response.end(JSON.stringify(messages))
    if (request.url === '/generate') return response.end(JSON.stringify({
      passage: 'The library ___ at nine every morning.', prompt: 'Choose the best way to complete the sentence.', options: ['opens', 'open', 'opening', 'opened up'],
      explanation: 'Однина у теперішньому часі.', checks: [{ name: 'four different options', passed: true, detail: '' }] }))
    if (request.url !== '/grade') return response.end('{"status":"ok"}')
    const { skill } = JSON.parse(body)
    response.end(JSON.stringify({
      criteria: { task: 'B2', coherence: 'B1', vocabulary: 'B2', grammar: 'B1' }, level: 'B1', position: 2.4, feedback: 'Думка зрозуміла. Додайте приклад.', flags: [], words: 40,
      ...(skill === 'speaking' ? { transcript: 'I think it is a good idea.' } : {}), corrections: [{ quote: 'peoples', correction: 'people', explanation: 'Множина без -s.' }] }))
  })
}).listen(graderPort, '127.0.0.1')

/** Just enough SMTP to receive real deliveries from nodemailer. */
createTcp(socket => {
  let buffer = ''
  let data = false
  let to = ''
  socket.setEncoding('utf8').on('error', () => undefined).write('220 test\r\n')
  socket.on('data', chunk => {
    buffer += chunk
    for (;;) {
      const end = buffer.indexOf(data ? '\r\n.\r\n' : '\r\n')
      if (end < 0) return
      const line = buffer.slice(0, end)
      buffer = buffer.slice(end + (data ? 5 : 2))
      if (data) {
        messages.push({ to, raw: line, text: decode(line) })
        data = false
        socket.write('250 stored\r\n')
      } else if (/^RCPT TO:/i.test(line)) { to = line.match(/<(.+?)>/)[1]; socket.write('250 ok\r\n') }
      else if (/^DATA/i.test(line)) { data = true; socket.write('354 go\r\n') }
      else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n')
      else socket.write('250 ok\r\n')
    }
  })
}).listen(smtpPort, '127.0.0.1')

function decode(raw) {
  const part = raw.split(/\r\n--/).find(section => /Content-Type: text\/plain/i.test(section)) ?? raw
  const split = part.indexOf('\r\n\r\n')
  const body = part.slice(split + 4)
  if (/base64/i.test(part.slice(0, split))) return Buffer.from(body, 'base64').toString('utf8')
  const bytes = body.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
  return Buffer.from(bytes, 'latin1').toString('utf8')
}
