window.__ModuleLoader__.load({
  id: '@local/dsh-custom-commands',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    // 模块级状态：命令视图即时更新，overlay 读取；
    // 同时每 5 秒轮询 Host API 同步（覆盖自动转晴、页面刷新等场景）。
    const weatherState = { current: 'clear', since: Date.now() }
    const timeState = { current: 'day' }

    // 客户端本地到期镜像（与 Host index.js 的 WEATHERS.duration 一致），
    // 即使 API 暂时不可达，雨/雷/雪也能按时自动转晴。
    // 不自动转晴：与 Host 的 WEATHERS.duration = Infinity 保持一致，天气保持到手动切换
    const DURATIONS = {}

    // 各时段的全屏色调（在天气效果之前铺底，互不覆盖）
    const TIME_TINTS = {
      dawn: 'rgba(255,170,190,0.10)', // 清晨：淡粉
      day: null, // 白昼：无色
      dusk: 'rgba(255,120,40,0.13)', // 黄昏：暖橙
      night: 'rgba(8,12,46,0.38)', // 夜晚：深蓝压暗
    }

    function setWeather(w) {
      if (weatherState.current === w) return
      weatherState.current = w
      weatherState.since = Date.now()
    }

    function setTime(t) {
      if (t && TIME_TINTS[t] !== undefined) timeState.current = t
    }

    function tickLocal() {
      const dur = DURATIONS[weatherState.current]
      if (dur && Date.now() - weatherState.since >= dur) {
        weatherState.current = 'clear'
        weatherState.since = Date.now()
      }
    }

    function WeatherOverlay() {
      const canvasRef = React.useRef(null)

      React.useEffect(() => {
        const canvas = canvasRef.current
        if (!canvas) return
        const ctx = canvas.getContext('2d')
        let raf = 0
        let W = 0, H = 0
        const rain = []
        const snow = []
        const motes = [] // 晴天漂浮的光尘
        const stars = [] // 夜晚晴空的星星
        let lightning = 0
        let flashCooldown = 0
        let sunPulse = 0

        function resize() {
          W = canvas.width = window.innerWidth
          H = canvas.height = window.innerHeight
          canvas.style.width = window.innerWidth + 'px'
          canvas.style.height = window.innerHeight + 'px'
          rain.length = 0
          snow.length = 0
          motes.length = 0
          stars.length = 0
          const n = Math.floor((W * H) / 30000)
          for (let i = 0; i < n; i++) {
            rain.push({
              x: Math.random() * W,
              y: Math.random() * H,
              len: 8 + Math.random() * 16,
              speed: 8 + Math.random() * 10,
            })
          }
          for (let i = 0; i < Math.floor(n / 2); i++) {
            snow.push({
              x: Math.random() * W,
              y: Math.random() * H,
              r: 2 + Math.random() * 2.5,
              speed: 0.8 + Math.random() * 1.2,
              drift: Math.random() * Math.PI * 2,
            })
          }
          for (let i = 0; i < Math.max(8, Math.floor(n / 3)); i++) {
            motes.push({
              x: Math.random() * W,
              y: Math.random() * H,
              r: 0.8 + Math.random() * 1.8,
              speed: 0.15 + Math.random() * 0.35,
              drift: Math.random() * Math.PI * 2,
              phase: Math.random() * Math.PI * 2,
            })
          }
          for (let i = 0; i < Math.floor(n * 1.5); i++) {
            stars.push({
              x: Math.random() * W,
              y: Math.random() * H * 0.75,
              r: 0.5 + Math.random() * 1.2,
              phase: Math.random() * Math.PI * 2,
            })
          }
        }
        resize()
        window.addEventListener('resize', resize)

        function draw() {
          ctx.clearRect(0, 0, W, H)
          tickLocal()
          const w = weatherState.current
          const t = timeState.current

          // ===== 时段色调铺底（先画，天气效果叠在上层，互不覆盖） =====
          const tint = TIME_TINTS[t]
          if (tint) {
            ctx.fillStyle = tint
            ctx.fillRect(0, 0, W, H)
          }

          // ===== 晴天：太阳光晕（白天）/ 星空月亮（夜晚）+ 漂浮光尘 =====
          if (w === 'clear') {
            if (t === 'night') {
              // 夜空星星闪烁
              for (const s of stars) {
                s.phase += 0.04
                const alpha = 0.3 + Math.sin(s.phase) * 0.3
                ctx.beginPath()
                ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2)
                ctx.fillStyle = `rgba(235,240,255,${Math.max(0.05, alpha)})`
                ctx.fill()
              }
              // 月亮
              const mx = W - 90
              const my = 70
              const moonGlow = ctx.createRadialGradient(mx, my, 0, mx, my, 70)
              moonGlow.addColorStop(0, 'rgba(220,228,255,0.4)')
              moonGlow.addColorStop(1, 'rgba(220,228,255,0)')
              ctx.fillStyle = moonGlow
              ctx.beginPath()
              ctx.arc(mx, my, 70, 0, Math.PI * 2)
              ctx.fill()
              ctx.fillStyle = 'rgba(235,238,245,0.85)'
              ctx.beginPath()
              ctx.arc(mx, my, 14, 0, Math.PI * 2)
              ctx.fill()
            } else {
              sunPulse += 0.02
              const sx = W - 90
              const sy = 70
              const breathe = 1 + Math.sin(sunPulse) * 0.08
              const glowR = 110 * breathe
              const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, glowR)
              const warm = t === 'dusk' ? '255,150,70' : t === 'dawn' ? '255,190,140' : '255,214,120'
              glow.addColorStop(0, `rgba(${warm},0.55)`)
              glow.addColorStop(0.35, `rgba(${warm},0.25)`)
              glow.addColorStop(1, `rgba(${warm},0)`)
              ctx.fillStyle = glow
              ctx.beginPath()
              ctx.arc(sx, sy, glowR, 0, Math.PI * 2)
              ctx.fill()
              ctx.fillStyle = `rgba(${warm},0.7)`
              ctx.beginPath()
              ctx.arc(sx, sy, 16 * breathe, 0, Math.PI * 2)
              ctx.fill()
            }
            // 缓慢漂浮的光尘（任何时段的晴天都有）
            for (const m of motes) {
              m.drift += 0.01
              m.phase += 0.03
              const alpha = 0.25 + Math.sin(m.phase) * 0.2
              ctx.beginPath()
              ctx.arc(m.x + Math.sin(m.drift) * 12, m.y, m.r, 0, Math.PI * 2)
              ctx.fillStyle = `rgba(255,220,140,${alpha})`
              ctx.fill()
              m.y -= m.speed
              if (m.y < -m.r) {
                m.y = H + m.r
                m.x = Math.random() * W
              }
            }
          }

          // ===== 雷暴：额外压暗 =====
          if (w === 'thunder') {
            ctx.fillStyle = 'rgba(10,10,24,0.22)'
            ctx.fillRect(0, 0, W, H)
          }

          // ===== 雨 / 雷暴的雨线 =====
          if (w === 'rain' || w === 'thunder') {
            ctx.strokeStyle = w === 'thunder' ? 'rgba(160,185,225,0.65)' : 'rgba(150,180,220,0.5)'
            ctx.lineWidth = w === 'thunder' ? 1.8 : 1.4
            for (const d of rain) {
              ctx.beginPath()
              ctx.moveTo(d.x, d.y)
              ctx.lineTo(d.x - 2, d.y + d.len)
              ctx.stroke()
              d.y += d.speed * (w === 'thunder' ? 1.4 : 1)
              d.x -= 0.5
              if (d.y > H) {
                d.y = -d.len
                d.x = Math.random() * W
              }
              if (d.x < 0) d.x = W
            }
          }

          // ===== 雪（蓝灰描边 + 白芯，浅色背景下也醒目） =====
          if (w === 'snow') {
            for (const s of snow) {
              s.drift += 0.02
              const px = s.x + Math.sin(s.drift) * 15
              // 外层蓝灰描边：保证在白底 UI 上可见
              ctx.beginPath()
              ctx.arc(px, s.y, s.r + 1.2, 0, Math.PI * 2)
              ctx.fillStyle = 'rgba(130,165,210,0.55)'
              ctx.fill()
              // 内层雪白
              ctx.beginPath()
              ctx.arc(px, s.y, s.r, 0, Math.PI * 2)
              ctx.fillStyle = 'rgba(255,255,255,0.95)'
              ctx.fill()
              // 大雪花的高光
              if (s.r > 2.8) {
                ctx.beginPath()
                ctx.arc(px - 0.6, s.y - 0.6, s.r * 0.4, 0, Math.PI * 2)
                ctx.fillStyle = 'rgba(255,255,255,1)'
                ctx.fill()
              }
              s.y += s.speed
              if (s.y > H) {
                s.y = -s.r
                s.x = Math.random() * W
              }
            }
          }

          // ===== 雷暴的闪电（更频繁） =====
          if (w === 'thunder') {
            if (flashCooldown > 0) flashCooldown--
            if (lightning > 0) {
              ctx.fillStyle = `rgba(220,235,255,${lightning})`
              ctx.fillRect(0, 0, W, H)
              lightning -= 0.06
            } else if (flashCooldown === 0 && Math.random() < 0.02) {
              lightning = 0.75
              flashCooldown = 30
              ctx.strokeStyle = 'rgba(230,240,255,0.95)'
              ctx.lineWidth = 3
              ctx.beginPath()
              let lx = W * (0.25 + Math.random() * 0.5)
              let ly = 0
              ctx.moveTo(lx, ly)
              while (ly < H * 0.6) {
                lx += (Math.random() - 0.5) * 50
                ly += Math.random() * 40
                ctx.lineTo(lx, ly)
              }
              ctx.stroke()
            }
          }

          raf = requestAnimationFrame(draw)
        }
        draw()

        // ===== Host 状态同步：每 5 秒轮询一次 =====
        // （命令行解析负责即时反馈，轮询负责兜底纠偏：自动转晴、页面刷新）
        let stop = false
        async function syncFromHost() {
          try {
            const resp = await fetch('/api/local/dsh-weather', { credentials: 'include' })
            if (!resp.ok) return
            const data = await resp.json()
            if (data && typeof data.weather === 'string') setWeather(data.weather)
            if (data && typeof data.time === 'string') setTime(data.time)
          } catch {
            // 网络/鉴权失败时静默，本地到期镜像仍在工作
          }
        }
        syncFromHost()
        const syncTimer = setInterval(() => {
          if (!stop) syncFromHost()
        }, 1200)

        return () => {
          stop = true
          clearInterval(syncTimer)
          cancelAnimationFrame(raf)
          window.removeEventListener('resize', resize)
        }
      }, [])

      return h('canvas', {
        ref: canvasRef,
        style: {
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          zIndex: 9999,
        },
      })
    }

    /** ===== MC 背包面板：🎒 按钮 + 9×4 格子，轮询 Host 背包数据 ===== */
    function Backpack() {
      const [open, setOpen] = React.useState(false)
      const [inv, setInv] = React.useState([])

      React.useEffect(() => {
        let stop = false
        async function poll() {
          try {
            const resp = await fetch('/api/local/dsh-weather', { credentials: 'include' })
            if (!resp.ok) return
            const data = await resp.json()
            if (!stop && Array.isArray(data.inventory)) setInv(data.inventory)
          } catch {
            // 静默，下一轮再试
          }
        }
        poll()
        const t = setInterval(() => {
          if (!stop) poll()
        }, 3000)
        return () => {
          stop = true
          clearInterval(t)
        }
      }, [])

      const slots = []
      for (let i = 0; i < 36; i++) slots.push(inv[i] ?? null)
      const used = inv.length

      const children = [
        // 🎒 悬浮按钮（左下角，避开右侧浮动球）
        h(
          'button',
          {
            key: 'btn',
            onClick: () => setOpen(!open),
            title: 'MC 背包',
            style: {
              position: 'fixed',
              left: '14px',
              bottom: '88px',
              zIndex: 10001,
              width: '44px',
              height: '44px',
              borderRadius: '12px',
              border: '2px solid #5a5a5a',
              background: open ? '#3c3c3c' : 'rgba(30,30,30,0.85)',
              fontSize: '22px',
              cursor: 'pointer',
              boxShadow: '0 2px 8px rgba(0,0,0,0.35)',
            },
          },
          '🎒',
        ),
      ]

      if (open) {
        children.push(
          h(
            'div',
            {
              key: 'panel',
              style: {
                position: 'fixed',
                left: '14px',
                bottom: '140px',
                zIndex: 10001,
                background: 'rgba(24,24,24,0.95)',
                border: '3px solid #555',
                borderRadius: '10px',
                padding: '10px',
                boxShadow: '0 6px 24px rgba(0,0,0,0.5)',
                userSelect: 'none',
              },
            },
            h(
              'div',
              {
                style: {
                  color: '#ddd',
                  fontSize: '13px',
                  marginBottom: '8px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '12px',
                },
              },
              h('span', null, `🎒 背包（${used}/36）`),
              h(
                'button',
                {
                  onClick: () => setOpen(false),
                  style: {
                    background: 'none',
                    border: 'none',
                    color: '#aaa',
                    fontSize: '16px',
                    cursor: 'pointer',
                    padding: '0 4px',
                  },
                },
                '✕',
              ),
            ),
            h(
              'div',
              {
                style: {
                  display: 'grid',
                  gridTemplateColumns: 'repeat(9, 34px)',
                  gap: '3px',
                },
              },
              slots.map((s, i) =>
                h(
                  'div',
                  {
                    key: i,
                    title: s ? `${s.label} ×${s.count}` : '',
                    style: {
                      width: '34px',
                      height: '34px',
                      background: s ? '#4a4a4a' : '#2e2e2e',
                      border: '2px solid #1b1b1b',
                      borderRadius: '4px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '18px',
                      position: 'relative',
                    },
                  },
                  s ? s.emoji : '',
                  s && s.count > 1
                    ? h(
                        'span',
                        {
                          style: {
                            position: 'absolute',
                            right: '1px',
                            bottom: '0',
                            fontSize: '10px',
                            fontWeight: 'bold',
                            color: '#fff',
                            textShadow: '1px 1px 0 #000',
                          },
                        },
                        String(s.count),
                      )
                    : null,
                ),
              ),
            ),
            inv.length === 0
              ? h(
                  'div',
                  { style: { color: '#777', fontSize: '12px', marginTop: '8px', textAlign: 'center' } },
                  '空空如也 —— 试试 /give diamond 3',
                )
              : null,
          ),
        )
      }

      return h(React.Fragment, null, ...children)
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register(
            { name: 'shell.overlay', id: 'dsh-weather-overlay', order: 90 },
            WeatherOverlay,
          ),
        )
        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register(
            { name: 'shell.overlay', id: 'dsh-backpack', order: 95 },
            Backpack,
          ),
        )
      },
    }
  },
})
