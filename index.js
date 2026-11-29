import z from '@deepseek-ai/schemastery'
import net from 'node:net'

export const name = 'dsh-custom-commands'
export const inject = ['commands', 'tools', 'connection']

export const Config = z.object({
  enabled: z.boolean().default(true),
  host: z.string().default(''),
  port: z.number().default(25575),
  password: z.string().default(''),
  timeoutMs: z.number().default(5000),
})

/** RCON 协议包 */
function makePacket(id, type, body) {
  const bodyBuf = Buffer.from(body, 'utf8')
  const length = 4 + 4 + bodyBuf.length + 2
  const buf = Buffer.alloc(4 + length)
  buf.writeInt32LE(length, 0)
  buf.writeInt32LE(id, 4)
  buf.writeInt32LE(type, 8)
  bodyBuf.copy(buf, 12)
  buf.writeInt16LE(0, 12 + bodyBuf.length)
  return buf
}

function rconExecute(host, port, password, command, timeoutMs) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, host)
    let buf = Buffer.alloc(0)
    let stage = 'auth'
    const timer = setTimeout(() => {
      socket.destroy()
      reject(new Error('RCON 超时'))
    }, timeoutMs)
    socket.on('connect', () => socket.write(makePacket(1, 3, password)))
    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk])
      while (buf.length >= 4) {
        const len = buf.readInt32LE(0)
        if (buf.length < 4 + len) break
        const packet = buf.subarray(4, 4 + len)
        buf = buf.subarray(4 + len)
        const id = packet.readInt32LE(0)
        const body = packet.subarray(8, packet.length - 2).toString('utf8')
        if (stage === 'auth') {
          if (id === -1) {
            clearTimeout(timer)
            socket.end()
            reject(new Error('RCON 认证失败（密码错误）'))
            return
          }
          stage = 'command'
          socket.write(makePacket(2, 2, command))
        } else if (stage === 'command') {
          clearTimeout(timer)
          resolve(body)
          socket.end()
          return
        }
      }
    })
    socket.on('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
  })
}

const SPAWNS = {
  zombie: '僵尸',
  creeper: '苦力怕',
  skeleton: '骷髅',
  pig: '猪',
  cow: '牛',
  chicken: '鸡',
}

/** ===== DSH 内部 MC 天气系统（本地模拟 + 时间推进） ===== */
const WEATHERS = {
  clear: { label: '晴天', emoji: '☀️', sky: '明亮', desc: '阳光明媚，万里无云', duration: Infinity },
  rain: { label: '雨天', emoji: '🌧️', sky: '阴沉', desc: '淅淅沥沥，下着小雨', duration: Infinity },
  thunder: { label: '雷暴', emoji: '⛈️', sky: '漆黑', desc: '乌云密布，电闪雷鸣', duration: Infinity },
  snow: { label: '雪天', emoji: '❄️', sky: '灰白', desc: '雪花飘飘，白茫茫一片', duration: Infinity },
}
let currentWeather = 'clear'
let weatherExpireAt = 0

/** 时间推进：非晴天到期自动转晴（懒更新，不依赖定时器） */
function tickWeather() {
  if (currentWeather !== 'clear' && weatherExpireAt > 0 && Date.now() >= weatherExpireAt) {
    currentWeather = 'clear'
    weatherExpireAt = 0
  }
}

function setWeather(kind) {
  tickWeather()
  currentWeather = kind
  const dur = WEATHERS[kind].duration
  weatherExpireAt = dur === Infinity ? 0 : Date.now() + dur
}

function weatherReport() {
  tickWeather()
  const w = WEATHERS[currentWeather]
  return `${w.emoji} ${w.label}\n天空：${w.sky}\n${w.desc}\n\n用法：/weather clear|rain|thunder|snow`
}

/** ===== DSH 内部时间系统（本地模拟，/time day|night|dusk|dawn） ===== */
const TIME_STATES = {
  dawn: { label: '清晨', emoji: '🌅', desc: '天色微亮，晨光熹微' },
  day: { label: '白昼', emoji: '🌞', desc: '日头正盛，四野明亮' },
  dusk: { label: '黄昏', emoji: '🌇', desc: '夕阳西下，暮色四合' },
  night: { label: '夜晚', emoji: '🌙', desc: '夜幕低垂，万籁俱寂' },
}
let currentTime = 'day'

function setTimeOfDay(kind) {
  currentTime = kind
}

function timeReport() {
  const t = TIME_STATES[currentTime]
  return `${t.emoji} ${t.label}\n${t.desc}\n\n用法：/time dawn|day|dusk|night（或直接给数值，走 MC 服务器）`
}

/** 时间关键词 → 内部状态（中英文都认） */
const TIME_ALIASES = {
  dawn: 'dawn', morning: 'dawn', 清晨: 'dawn', 黎明: 'dawn', 早上: 'dawn',
  day: 'day', noon: 'day', 白昼: 'day', 白天: 'day', 中午: 'day',
  dusk: 'dusk', evening: 'dusk', 黄昏: 'dusk', 傍晚: 'dusk',
  night: 'night', midnight: 'night', 夜晚: 'night', 晚上: 'night', 深夜: 'night',
}

/** ===== MC 背包（本地模拟；未配置 MC 服务器时 /give 进背包） ===== */
const ITEMS = {
  diamond: { emoji: '💎', label: '钻石' }, emerald: { emoji: '💚', label: '绿宝石' },
  gold_ingot: { emoji: '🪙', label: '金锭' }, iron_ingot: { emoji: '⚙️', label: '铁锭' },
  netherite_ingot: { emoji: '🟪', label: '下界合金锭' }, redstone: { emoji: '🔴', label: '红石' },
  lapis: { emoji: '🔵', label: '青金石' }, coal: { emoji: '⚫', label: '煤炭' },
  sword: { emoji: '🗡️', label: '剑' }, bow: { emoji: '🏹', label: '弓' },
  arrow: { emoji: '➶', label: '箭' }, shield: { emoji: '🛡️', label: '盾牌' },
  trident: { emoji: '🔱', label: '三叉戟' }, axe: { emoji: '🪓', label: '斧头' },
  pickaxe: { emoji: '⛏️', label: '镐子' }, totem: { emoji: '🗿', label: '不死图腾' },
  elytra: { emoji: '🪽', label: '鞘翅' }, apple: { emoji: '🍎', label: '苹果' },
  golden_apple: { emoji: '🍏', label: '金苹果' }, bread: { emoji: '🍞', label: '面包' },
  cake: { emoji: '🍰', label: '蛋糕' }, cookie: { emoji: '🍪', label: '曲奇' },
  beef: { emoji: '🥩', label: '牛排' }, chicken: { emoji: '🍗', label: '烤鸡' },
  fish: { emoji: '🐟', label: '鱼' }, carrot: { emoji: '🥕', label: '胡萝卜' },
  potato: { emoji: '🥔', label: '土豆' }, milk: { emoji: '🥛', label: '牛奶' },
  egg: { emoji: '🥚', label: '鸡蛋' }, honey: { emoji: '🍯', label: '蜂蜜' },
  potion: { emoji: '🧪', label: '药水' }, book: { emoji: '📖', label: '书' },
  enchanted_book: { emoji: '📕', label: '附魔书' }, ender_pearl: { emoji: '🟣', label: '末影珍珠' },
  eye_of_ender: { emoji: '👁️', label: '末影之眼' }, tnt: { emoji: '🧨', label: 'TNT' },
  torch: { emoji: '🔥', label: '火把' }, lantern: { emoji: '🏮', label: '灯笼' },
  compass: { emoji: '🧭', label: '指南针' }, clock: { emoji: '⏰', label: '时钟' },
  map: { emoji: '🗺️', label: '地图' }, bed: { emoji: '🛏️', label: '床' },
  bucket: { emoji: '🪣', label: '桶' }, boat: { emoji: '⛵', label: '船' },
  chest: { emoji: '📦', label: '箱子' }, anvil: { emoji: '🔨', label: '铁砧' },
  enchanting_table: { emoji: '🔮', label: '附魔台' }, brewing_stand: { emoji: '⚗️', label: '酿造台' },
  obsidian: { emoji: '⬛', label: '黑曜石' }, glass: { emoji: '🪟', label: '玻璃' },
  wood: { emoji: '🪵', label: '木头' }, stone: { emoji: '🪨', label: '石头' },
  dirt: { emoji: '🟫', label: '泥土' }, cactus: { emoji: '🌵', label: '仙人掌' },
  flower: { emoji: '🌸', label: '花' }, mushroom: { emoji: '🍄', label: '蘑菇' },
  wheat: { emoji: '🌾', label: '小麦' }, pumpkin: { emoji: '🎃', label: '南瓜' },
  melon: { emoji: '🍉', label: '西瓜' }, feather: { emoji: '🪶', label: '羽毛' },
  bone: { emoji: '🦴', label: '骨头' }, string: { emoji: '🧵', label: '线' },
  saddle: { emoji: '🐴', label: '鞍' }, dragon_egg: { emoji: '🐉', label: '龙蛋' },
  wither_rose: { emoji: '🥀', label: '凋零玫瑰' }, music_disc: { emoji: '💿', label: '唱片' },
  bell: { emoji: '🔔', label: '钟' }, cake_candle: { emoji: '🎂', label: '生日蛋糕' },
}

/** 中文别名 → 物品 id */
const CN_ITEMS = {}
for (const [id, it] of Object.entries(ITEMS)) CN_ITEMS[it.label] = id
Object.assign(CN_ITEMS, {
  钻石剑: 'sword', 金苹果: 'golden_apple', 不死图腾: 'totem', 末影珍珠: 'ender_pearl',
  附魔书: 'enchanted_book', 黑曜石: 'obsidian', 凋零玫瑰: 'wither_rose',
})

const BACKPACK_SLOTS = 36
const STACK_MAX = 64
/** @type {{ id: string, count: number }[]} */
let backpack = []

/** 往背包放物品，返回实际放进去的数量 */
function addItem(id, count) {
  let left = count
  for (const slot of backpack) {
    if (left <= 0) break
    if (slot.id === id && slot.count < STACK_MAX) {
      const add = Math.min(STACK_MAX - slot.count, left)
      slot.count += add
      left -= add
    }
  }
  while (left > 0 && backpack.length < BACKPACK_SLOTS) {
    const add = Math.min(STACK_MAX, left)
    backpack.push({ id, count: add })
    left -= add
  }
  return count - left
}

function inventoryPayload() {
  return backpack.map((s) => {
    const it = ITEMS[s.id] ?? { emoji: '🎁', label: s.id }
    return { id: s.id, count: s.count, emoji: it.emoji, label: it.label }
  })
}

const COMMANDS = [
  { name: 'summon', desc: '召唤 Minecraft 实体（需 MC 服务器）', hint: '<实体，如 zombie>', kind: 'rcon', build: (a) => `summon ${a}`, needArg: true, listHint: () => `预设：${Object.keys(SPAWNS).join(' / ')}` },
  { name: 'give', desc: '获得物品放进背包（本地背包；配置 MC 服务器后走 RCON）', hint: '<物品> [数量]', kind: 'give', build: (a) => `give @p ${a}`, needArg: true, listHint: () => `例：diamond 3 / 苹果 / tnt 64` },
  { name: 'tpcoord', desc: '传送到坐标（需 MC 服务器；/tp 已被 dsh-mc-commands 占用）', hint: '<x> <y> <z>', kind: 'rcon', build: (a) => `tp @p ${a}`, needArg: true },
  { name: 'time', desc: '切换 DSH 时间（清晨/白昼/黄昏/夜晚，本地生效；给数值则走 MC 服务器）', hint: '<dawn|day|dusk|night|数值>', kind: 'time', build: (a) => `time set ${a}`, needArg: false },
  { name: 'weather', desc: '切换 DSH 的 MC 天气（本地模拟，会随时间转晴）', hint: '<clear|rain|thunder|snow>', kind: 'weather', needArg: false },
  { name: 'list', desc: '查看在线玩家（需 MC 服务器）', hint: '', kind: 'rcon', build: () => 'list', needArg: false },
  { name: 'help', desc: '查看所有 MC 指令', hint: '', kind: 'help', needArg: false },
]

function helpText() {
  const lines = COMMANDS.filter((c) => c.kind !== 'help').map((c) => `/${c.name}${c.hint ? ' ' + c.hint : ''} — ${c.desc}`)
  tickWeather()
  const w = WEATHERS[currentWeather]
  const t = TIME_STATES[currentTime]
  return `【MC 指令操控台】\n当前天气：${w.emoji} ${w.label}（天空${w.sky}）\n当前时间：${t.emoji} ${t.label}\n\n${lines.join('\n')}`
}

export function apply(ctx, config) {
  const cfg = config

  for (const cmd of COMMANDS) {
    ctx.effect(
      () =>
        ctx.commands.register({
          name: cmd.name,
          description: cmd.desc,
          input: { hint: cmd.hint || '<无>' },
          handler: async ({ rawInput }) => {
            if (!cfg.enabled) return { kind: 'error', text: 'MC 指令已禁用' }
            if (cmd.kind === 'help') return { kind: 'success', text: helpText() }

            const arg = String(rawInput ?? '').trim()
            if (cmd.needArg && !arg) {
              const extra = cmd.listHint ? '\n' + cmd.listHint() : ''
              return { kind: 'error', text: `用法：/${cmd.name} ${cmd.hint}${extra}` }
            }

            // 天气
            if (cmd.kind === 'weather') {
              const w = arg.toLowerCase()
              if (!w) return { kind: 'success', text: weatherReport() }
              if (!WEATHERS[w]) {
                return { kind: 'error', text: `未知天气「${w}」\n可用：clear/rain/thunder/snow` }
              }
              setWeather(w)
              const info = WEATHERS[w]
              const durTxt = info.duration === Infinity ? '' : `\n（约 ${Math.round(info.duration / 1000)} 秒后自动转晴）`
              return { kind: 'success', text: `天气已切换：${info.emoji} ${info.label}\n天空：${info.sky}\n${info.desc}${durTxt}` }
            }

            // 时间（本地模拟；无法识别的参数回落到 MC 服务器）
            if (cmd.kind === 'time') {
              const key = TIME_ALIASES[arg.toLowerCase()] ?? TIME_ALIASES[arg]
              if (!arg) return { kind: 'success', text: timeReport() }
              if (key) {
                setTimeOfDay(key)
                const info = TIME_STATES[key]
                return { kind: 'success', text: `时间已切换：${info.emoji} ${info.label}\n${info.desc}` }
              }
              // 非时间关键词（如 "set 1000"、"1000"）走下面的 RCON 分支
            }

            // 给予物品：未配置 MC 服务器时进本地背包
            if (cmd.kind === 'give' && !cfg.host) {
              const parts = arg.split(/\s+/)
              let id = CN_ITEMS[parts[0]] ?? parts[0].toLowerCase()
              let count = parts[1] === undefined ? 1 : Number.parseInt(parts[1], 10)
              if (!Number.isInteger(count) || count < 1) count = 1
              count = Math.min(count, 640)
              const item = ITEMS[id] ?? { emoji: '🎁', label: parts[0] }
              const added = addItem(id, count)
              if (added === 0) return { kind: 'error', text: `背包已满（${BACKPACK_SLOTS} 格），装不下 ${item.emoji} ${item.label}` }
              const short = added < count ? `\n（背包格子不够，只装下 ${added}/${count}）` : ''
              return { kind: 'success', text: `已获得：${item.emoji} ${item.label} ×${added}\n背包占用 ${backpack.length}/${BACKPACK_SLOTS} 格${short}` }
            }

            // RCON
            const mcCmd = cmd.build(arg)
            if (!cfg.host) return { kind: 'success', text: `【预览】/${mcCmd}\n（未配置 MC 服务器）` }
            try {
              const resp = await rconExecute(cfg.host, cfg.port, cfg.password, mcCmd, cfg.timeoutMs)
              return { kind: 'success', text: `✅ /${mcCmd}\n服务器返回：${resp && resp.length ? resp : '(无输出)'}` }
            } catch (err) {
              return { kind: 'error', text: `❌ 执行失败：${err?.message ?? err}` }
            }
          },
        }),
      `mc-command: ${cmd.name}`,
    )
  }

  // AI 可查天气的工具（让天气成为「可观察状态」）
  ctx.effect(
    () =>
      ctx.tools.register({
        name: 'check_weather',
        description: '查看当前 DSH 的 MC 天气（晴天/雨天/雷暴/雪天），用于在回复里体现氛围。',
        parameters: { type: 'object', additionalProperties: false, properties: {} },
        output: {
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              weather: { type: 'string' },
              sky: { type: 'string' },
              emoji: { type: 'string' },
              desc: { type: 'string' },
            },
            required: ['weather'],
          },
          render: (_a, v) => [{ type: 'text', text: `${v.emoji ?? ''} ${v.weather}（天空${v.sky ?? '?'}）：${v.desc ?? ''}` }],
        },
        async execute() {
          tickWeather()
          const w = WEATHERS[currentWeather]
          return { weather: w.label, sky: w.sky, emoji: w.emoji, desc: w.desc }
        },
      }),
    'mc-command: check_weather tool',
  )

  // AI 可直接切换天气/时间的工具（用户说"下雨""天亮"时无需手动敲斜杠指令）
  ctx.effect(
    () =>
      ctx.tools.register({
        name: 'set_weather',
        description: '切换 DSH 的 MC 天气/时间状态（立刻生效并同步到网页覆盖层）。用户用自然语言要求改变天气或时间（如"下雨""天晴""切到夜晚"）时调用。',
        parameters: {
          type: 'object',
          additionalProperties: false,
          properties: {
            weather: { type: 'string', enum: ['clear', 'rain', 'thunder', 'snow'], description: '目标天气；不改变可省略' },
            time: { type: 'string', enum: ['dawn', 'day', 'dusk', 'night'], description: '目标时段；不改变可省略' },
          },
        },
        output: {
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              weather: { type: 'string' },
              time: { type: 'string' },
              text: { type: 'string' },
            },
            required: ['weather', 'time', 'text'],
          },
          render: (_a, v) => [{ type: 'text', text: v.text }],
        },
        async execute(args) {
          if (!args?.weather && !args?.time) throw new Error('weather 和 time 至少要给一个')
          if (args.weather) {
            if (!WEATHERS[args.weather]) throw new Error(`未知天气「${args.weather}」`)
            setWeather(args.weather)
          }
          if (args.time) {
            if (!TIME_STATES[args.time]) throw new Error(`未知时段「${args.time}」`)
            setTimeOfDay(args.time)
          }
          tickWeather()
          const w = WEATHERS[currentWeather]
          const t = TIME_STATES[currentTime]
          return {
            weather: currentWeather,
            time: currentTime,
            text: `已切换：${w.emoji} ${w.label} · ${t.emoji} ${t.label}`,
          }
        },
      }),
    'mc-command: set_weather tool',
  )

  // Host → Client 天气状态 API（客户端覆盖层轮询它来渲染雨雪）
  ctx.effect(
    () =>
      ctx.connection.fetch.register({
        path: '/api/local/dsh-weather',
        methods: ['GET', 'HEAD'],
        requestBody: 'buffered',
        fetch: async () => {
          tickWeather()
          const w = WEATHERS[currentWeather]
          const t = TIME_STATES[currentTime]
          return new Response(
            JSON.stringify({
              weather: currentWeather,
              label: w.label,
              emoji: w.emoji,
              sky: w.sky,
              desc: w.desc,
              time: currentTime,
              timeLabel: t.label,
              timeEmoji: t.emoji,
              inventory: inventoryPayload(),
            }),
            { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } },
          )
        },
      }),
    'mc-command: weather api',
  )
}

export default { name, inject, Config, apply }
