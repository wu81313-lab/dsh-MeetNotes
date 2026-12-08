import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import z from '@deepseek-ai/schemastery'

const __dirname = dirname(fileURLToPath(import.meta.url))

export const inject = ['tools']

export const Config = z.object({
  outputDir: z.string().description('文字稿默认落盘目录（开始录制时未单独指定则用这里）').default(''),
  pythonPath: z.string().description('Python 解释器绝对路径').default('C:\\Python314\\python.exe'),
  modelPath: z.string().description('FunASR 模型名或本地路径（SenseVoiceSmall 或 Paraformer）').default('iic/SenseVoiceSmall'),
  autoDeleteAudio: z.boolean().description('转写完成后自动删除录音文件').default(true),
})

export function apply(ctx, config) {
  const PYTHON = config.pythonPath || 'C:\\Python314\\python.exe'
  const MODEL_DIR = config.modelPath || ''
  let DEFAULT_DIR = config.outputDir || ''
  let AUTO_DELETE_AUDIO = config.autoDeleteAudio !== false

  const state = { status: 'idle', proc: null, outDir: null, outputDir: null, startedAt: null }

  const runPython = (args) => spawn(PYTHON, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })

  const waitClose = (proc, timeoutMs) => new Promise((resolve, reject) => {
    const to = setTimeout(() => { try { proc.kill() } catch {}; reject(new Error('子进程超时')) }, timeoutMs)
    proc.once('close', (code) => { clearTimeout(to); resolve(code) })
    proc.once('error', (e) => { clearTimeout(to); reject(e) })
  })

  const capturePython = (args) => new Promise((resolve, reject) => {
    const proc = spawn(PYTHON, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    let out = ''
    let err = ''
    proc.stdout.on('data', (d) => { out += d.toString('utf-8') })
    proc.stderr.on('data', (d) => { err += d.toString('utf-8') })
    proc.once('close', (code) => {
      if (code === 0) resolve(out)
      else reject(new Error(err || ('exit ' + code)))
    })
    proc.once('error', reject)
  })

  const readBody = (req) => new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (c) => { size += c.length; if (size > 512 * 1024) { reject(new Error('请求体过大')); req.destroy(); return } chunks.push(c) })
    req.on('end', () => {
      if (chunks.length === 0) return resolve({})
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf-8'))) } catch { reject(new Error('请求体不是合法 JSON')) }
    })
    req.on('error', reject)
  })

  async function startRecording(outputDir) {
    if (state.status === 'recording') throw new Error('已在录制中，请先结束')
    if (state.status === 'transcribing') throw new Error('正在转写中，请稍候')
    const baseDir = outputDir || DEFAULT_DIR || process.cwd()
    const outDir = join(baseDir, `meeting_${Date.now()}`)
    mkdirSync(baseDir, { recursive: true })
    const stopFile = join(tmpdir(), `meeting_${Date.now()}.stop`)
    try { rmSync(stopFile, { force: true }) } catch {}
    const script = join(__dirname, 'scripts', 'record.py')
    const proc = runPython([script, '--out-dir', outDir, '--stop-file', stopFile])
    proc.stderr.on('data', () => {})
    state.status = 'recording'
    state.proc = proc
    state.outDir = outDir
    state.stopFile = stopFile
    state.outputDir = baseDir
    state.startedAt = Date.now()
    return { status: 'recording', startedAt: new Date(state.startedAt).toISOString(), outputDir: state.outputDir, audioDir: outDir }
  }

  async function stopRecording() {
    if (state.status !== 'recording') throw new Error('当前未在录制')
    const proc = state.proc
    try {
      if (state.stopFile) writeFileSync(state.stopFile, '1')
      else { proc.stdin.write('\n'); proc.stdin.end() }
    } catch {}
    try {
      // 大文件（1-2 小时录音约 500-600MB）保存耗时长，给足 3 分钟
      await waitClose(proc, 180000)
      state.status = 'transcribing'
      const txtTemp = join(tmpdir(), `meeting_${Date.now()}.txt`)
      const script = join(__dirname, 'scripts', 'transcribe.py')
      const remoteWav = join(state.outDir, 'remote.wav')
      const localWav = join(state.outDir, 'local.wav')
      const tp = runPython([script, '--remote-wav', remoteWav, '--local-wav', localWav, '--out', txtTemp])
      // 长会议双路转写可能几十分钟，给足 2 小时
      const code = await waitClose(tp, 7200000)
      if (code !== 0) throw new Error('转写进程退出码 ' + code)
      const text = readFileSync(txtTemp, 'utf-8')
      mkdirSync(state.outputDir, { recursive: true })
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
      const outFile = join(state.outputDir, `会议记录_${stamp}.md`)
      writeFileSync(outFile, `# 会议记录 ${stamp}\n\n${text}\n`, 'utf-8')
      if (AUTO_DELETE_AUDIO && state.outDir) {
        try { rmSync(state.outDir, { recursive: true, force: true }) } catch {}
      }
      return { status: 'done', outputFile: outFile, text }
    } finally {
      // 无论成功失败都重置状态，避免卡在 recording/transcribing
      state.status = 'idle'
      state.proc = null
    }
  }

  function audioInfo() {
    const roots = new Set([tmpdir()])
    if (DEFAULT_DIR) roots.add(DEFAULT_DIR)
    let bytes = 0
    let count = 0
    for (const root of roots) {
      try {
        for (const name of readdirSync(root)) {
          if (!name.startsWith('meeting_')) continue
          const p = join(root, name)
          try {
            const st = statSync(p)
            if (!st.isDirectory()) continue
            count++
            for (const f of readdirSync(p)) {
              try { bytes += statSync(join(p, f)).size } catch {}
            }
          } catch {}
        }
      } catch {}
    }
    return { count, bytes }
  }

  async function cleanupAudio() {
    const roots = new Set([tmpdir()])
    if (DEFAULT_DIR) roots.add(DEFAULT_DIR)
    let count = 0
    let bytes = 0
    for (const root of roots) {
      try {
        for (const name of readdirSync(root)) {
          if (!name.startsWith('meeting_')) continue
          const p = join(root, name)
          try {
            const st = statSync(p)
            if (!st.isDirectory()) continue
            for (const f of readdirSync(p)) {
              try { bytes += statSync(join(p, f)).size } catch {}
            }
            rmSync(p, { recursive: true, force: true })
            count++
          } catch {}
        }
      } catch {}
    }
    return { deleted: count, bytes }
  }

  function getStatus() {
    return { status: state.status, outputDir: state.outputDir || '' }
  }

  function getSettings() {
    return { outputDir: DEFAULT_DIR, pythonPath: PYTHON, modelPath: MODEL_DIR, autoDeleteAudio: AUTO_DELETE_AUDIO }
  }

  async function saveSettings(patch) {
    if (typeof patch.outputDir === 'string') DEFAULT_DIR = patch.outputDir
    if (typeof patch.autoDeleteAudio === 'boolean') AUTO_DELETE_AUDIO = patch.autoDeleteAudio
    try {
      const entry = ctx.fiber?.entry
      const editor = ctx.get('configEditor')
      if (entry !== undefined && editor !== undefined) {
        await editor.edit(entry, (current) => ({
          ...(current || {}),
          ...(typeof patch.outputDir === 'string' ? { outputDir: patch.outputDir } : {}),
          ...(typeof patch.autoDeleteAudio === 'boolean' ? { autoDeleteAudio: patch.autoDeleteAudio } : {}),
        }))
      }
    } catch { /* 持久化失败不影响内存值 */ }
    return { outputDir: DEFAULT_DIR, autoDeleteAudio: AUTO_DELETE_AUDIO }
  }

  async function listDevices() {
    const script = join(__dirname, 'scripts', 'list_devices.py')
    const raw = await capturePython([script])
    try { return JSON.parse(raw) } catch { return { speakers: [], mics: [], cable: null, mic: null } }
  }

  const NIRCMD = join(__dirname, 'scripts', 'nircmdc.exe')

  async function getSpeaker() {
    const script = join(__dirname, 'scripts', 'get_speaker.py')
    const raw = await capturePython([script])
    return raw.trim()
  }

  async function toggleSpeaker() {
    const current = await getSpeaker()
    const isCable = current.includes('CABLE')
    const target = isCable ? '扬声器' : 'CABLE Input'
    await new Promise((resolve) => {
      const proc = spawn(NIRCMD, ['setdefaultsounddevice', target, '1'], { windowsHide: true })
      proc.once('close', () => resolve())
      proc.once('error', () => resolve())
    })
    await new Promise((r) => setTimeout(r, 400))
    const after = await getSpeaker()
    return { switchedTo: target, current: after }
  }

  async function openListenSettings() {
    // 打开「声音」对话框的「录制」标签页（CABLE Output 就在里面）
    await new Promise((resolve) => {
      const proc = spawn('rundll32.exe', ['shell32.dll,Control_RunDLL', 'mmsys.cpl,,2'], { windowsHide: false })
      proc.once('close', () => resolve())
      proc.once('error', () => resolve())
      setTimeout(resolve, 2000)
    })
    return { opened: true }
  }

  // 工具（Agent 对话触发）
  const disposeTool = ctx.tools.register({
    name: 'meeting_record',
    description: '会议录音转写：action=start 开始录制双方对话（可选 outputDir 指定文字稿落盘目录）；action=stop 结束录制并自动转写为文字稿保存到指定目录；action=status 查询当前状态。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['start', 'stop', 'status'] },
        outputDir: { type: 'string', description: '文字稿落盘目录，仅 start 时生效；缺省用插件配置的默认目录或工作目录' },
      },
      required: ['action'],
    },
    output: {
      schema: { type: 'object', properties: { status: { type: 'string' }, outputFile: { type: 'string' }, outputDir: { type: 'string' }, text: { type: 'string' } } },
      render(args, value) {
        return [{ type: 'text', text: JSON.stringify(value ?? {}) }]
      },
    },
    async execute(args) {
      try {
        if (args.action === 'start') return await startRecording(args.outputDir)
        if (args.action === 'stop') return await stopRecording()
        if (args.action === 'status') return getStatus()
        return { status: 'error', message: '未知 action' }
      } catch (e) {
        return { status: 'error', message: String((e && e.message) || e) }
      }
    },
  })

  // Web API（UI 面板触发）
  const json = (res, status, payload) => {
    const body = Buffer.from(JSON.stringify(payload), 'utf8')
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
    res.end(body)
  }
  const handler = async (req, res) => {
    const method = (req.method ?? 'GET').toUpperCase()
    const url = new URL(req.url ?? '/', 'http://localhost')
    const route = url.pathname.slice('/meeting-transcriber-api'.length).replace(/\/+$/, '') || '/'
    try {
      if (method === 'GET' && route === '/status') return json(res, 200, getStatus())
      if (method === 'GET' && route === '/settings') return json(res, 200, getSettings())
      if (method === 'GET' && route === '/devices') return json(res, 200, await listDevices())
      if (method === 'GET' && route === '/audio-info') return json(res, 200, audioInfo())
      if (method === 'POST' && route === '/cleanup-audio') return json(res, 200, await cleanupAudio())
      if (method === 'GET' && route === '/speaker') return json(res, 200, { speaker: await getSpeaker() })
      if (method === 'POST' && route === '/speaker/toggle') return json(res, 200, await toggleSpeaker())
      if (method === 'POST' && route === '/open-sound-settings') return json(res, 200, await openListenSettings())
      if (method === 'POST' && route === '/start') return json(res, 200, await startRecording())
      if (method === 'POST' && route === '/stop') return json(res, 200, await stopRecording())
      if (method === 'POST' && route === '/settings') {
        const body = await readBody(req)
        return json(res, 200, await saveSettings(body))
      }
      json(res, 404, { error: `未知接口 ${method} ${route}` })
    } catch (e) {
      json(res, 400, { error: String((e && e.message) || e) })
    }
  }
  const tryRegisterWeb = () => {
    try {
      const webServer = ctx.get('webServer')
      if (webServer === undefined || typeof webServer.register !== 'function') return false
      ctx.effect(() => webServer.register({ kind: 'prefix', path: '/meeting-transcriber-api', handler }), 'meeting-transcriber: web api')
      return true
    } catch {
      return false
    }
  }
  if (!tryRegisterWeb()) {
    let attempts = 0
    const waitTimer = setInterval(() => {
      attempts += 1
      if (tryRegisterWeb() || attempts >= 60) clearInterval(waitTimer)
    }, 500)
    if (typeof waitTimer.unref === 'function') waitTimer.unref()
    ctx.effect(() => () => clearInterval(waitTimer), 'meeting-transcriber: web api wait')
  }

  return () => {
    disposeTool()
    if (state.proc) { try { state.proc.kill() } catch {} }
  }
}
