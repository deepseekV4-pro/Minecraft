# dsh-custom-commands

给 [DeepSeek Harness](https://github.com/deepseek-ai/dsh) 加上一套 **Minecraft 风格的斜杠指令**，以及一套跟指令联动的**天气 / 时间环境系统**：下雨、下雪、雷暴、晴天，清晨 / 白昼 / 黄昏 / 夜晚，全屏 canvas 覆盖层实时渲染。

命令一执行，Host 立刻改状态，Web 端覆盖层跟着变——不是贴图，是真的在画。

## 功能

### 斜杠指令

| 指令 | 说明 |
|---|---|
| `/summon <实体>` | 召唤实体（需配置 MC 服务器 RCON） |
| `/give <物品> [数量]` | 获得物品；未配服务器时进**本地背包** |
| `/tpcoord <x> <y> <z>` | 传送到坐标（需 RCON；`/tp` 已被其他插件占用，故改名） |
| `/time <dawn\|day\|dusk\|night\|数值>` | 切换 DSH 时段，本地生效；给数值则走 RCON |
| `/weather <clear\|rain\|thunder\|snow>` | 切换 DSH 天气，本地模拟 |
| `/list` | 查看在线玩家（需 RCON） |
| `/help` | 列出全部指令 |

> 指令名只能**小写**，斜杠必须是**半角 `/`**，斜杠后要跟空格或直接发送。

### 环境效果

- **雨**：斜向雨线，带风偏移
- **雷暴**：雨线更亮 + 额外压暗 + 随机闪电闪光
- **雪**：飘落雪片
- **晴**：白天是太阳光晕 + 漂浮光尘，夜晚是星星闪烁 + 月亮
- **时段色调**：清晨淡粉、黄昏暖橙、夜晚深蓝压暗
- 覆盖层是 `pointer-events: none`，不挡任何操作

### 背包

`/give` 在没配 MC 服务器时把物品放进本地 9×4 背包，右下角 🎒 面板可查看。

### AI 也能感知天气

注册了两个 Tool，模型可以直接读写当前环境：

- `check_weather` — 查当前天气/时段，用来在回复里体现氛围
- `set_weather` — 改天气/时段（用户说「下雨」「天晴」「切到夜晚」时调用）

### Host ↔ Client 同步

- `GET /api/local/dsh-weather` — 返回完整环境状态（天气、时段、背包）
- 客户端 1.2s 轮询兜底：页面刷新、多标签页、自动转晴都能对齐
- 客户端 bundle 变更由 DSH 的 `client-hmr` 自动热推，无需重启 `dsh web`

## 安装

```bash
# 作为 profile bundle 安装
dsh plugin install github:YOUR_NAME/dsh-custom-commands

# 或直接 link 本地源码
# 在 profile 的 package.json 里加：
#   "@local/dsh-custom-commands": "link:/path/to/dsh-custom-commands"
# 并把 "@local/dsh-custom-commands" 加进 dsh.profile.bundles
```

## 配置

`cordis.patch.yml` 会注入一份默认配置：

```yaml
- insert:
    - id: dsh-custom-commands
      name: '@local/dsh-custom-commands'
      config:
        enabled: true
        host: ''        # MC 服务器地址，留空则指令走本地模拟
        port: 25575     # RCON 端口
        password: ''    # RCON 密码
        timeoutMs: 5000
```

填了 `host` / `port` / `password` 之后，`/summon`、`/tpcoord`、`/list` 才会真正连 RCON 执行；`/weather` 和 `/time` 始终在本地生效。

## 开发

```bash
node --check index.js    # Host 侧
node --check client.js   # 客户端侧
```

Host 侧（`index.js`）是普通 Cordis 插件；客户端侧（`client.js`）必须通过 `window.__ModuleLoader__.load({ id, factory })` 注册，React 用 `require('react')` 取。

## 已知限制

- 覆盖层效果是 Canvas 2D 软绘，低端机大量粒子时会掉帧（每 30000 像素约 1 个粒子，可按需调）
- `/tp` 这个名字占用了会被其他 MC 类插件抢，所以这里叫 `/tpcoord`
- 天气/时段状态存在 Host 内存里，`dsh web` 重启后回到「晴天 · 白昼」

## License

MIT
