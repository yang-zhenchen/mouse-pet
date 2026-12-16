# MousePet 项目上下文

给接手的 Agent（或未来的自己）看的速查。最后更新 2026-12-16，版本 **2.5**。

## 是什么

Windows 桌面宠物：统计鼠标移动距离、左右键、滚轮和键盘，右侧显示键盘仪表盘；支持三个形象（大肥鱼 / ChatGPT Q 版 / Claude Q 版）。Python 3.9+ 标准库（tkinter + ctypes），**运行时不需要第三方包**。

## 位置与仓库

- 本地：`D:\dshwork\mouse-pet`（DSH 工作区标题为「桌宠」）
- GitHub：https://github.com/yang-zhenchen/mouse-pet
- Release：`v2.5`（源码 zip；当前未重新打 exe，`v2.1` 有 `MousePet-v2.1-win64.zip`）
- 发版流程：tag `vX.Y.Z` → `.github/workflows/release-app.yml` 用 `GITHUB_TOKEN` 自动建 GitHub Release；插件 tag 单独用 `plugin-vX.Y.Z`（`release-plugin.yml` 发 npm）
- 网络：本机代理 `127.0.0.1:7890`；仓库里已设 `git config http.proxy`
- DSH 插件：`integrations/dsh-task-notify/`，npm 包名 `@yangzhenchen/dsh-mousepet-notify`，当前 desktop 配置里是 link 安装；默认读 `%APPDATA%\MousePet\task_notify.json`。发布 npm 后可从 registry 安装，DSH 才会提示更新。

## 运行 / 打包

```powershell
python mouse_pet.py                     # 会自动转 pythonw，无控制台
cscript //nologo 启动鼠标桌宠.vbs        # 双击启动
cscript //nologo 启动鼠标桌宠.vbs /find-python   # 看它选了哪个 Python
build_exe.bat                           # PyInstaller 打包到 dist\MousePet\
```

## 架构要点

- **Tracker**（钩子线程）：`WH_MOUSE_LL` + `WH_KEYBOARD_LL`；`MAX_JUMP` 过滤跨屏跳变；记录 `keys` / `combos` / `hours` / `kpm` 等；每 5 秒 flush 到 `data/stats.json`；启动时 `restore()` 接上当天。
- **MousePet**：双层窗口。`root` 画圆角卡片（`-alpha` 透明度），`front` 画角色和文字（`-transparentcolor` 键控透明）；`_front_on_top()` 维持层序。
- **布局**：完整 380×224，迷你 128×138；所有坐标是逻辑值 × `self.s`（dpi/96）。
- **键盘仪表盘**：手速 / 峰值、24 小时节奏条、组合键 TOP5、今日人格。
- **形象**：`SKIN_PREFIX` = fish→`dfy`、chatgpt→`gpt`、claude→`claude`；`assets/` 下每个角色 10 档高度。
- **表情**：大肥鱼 16 格 + `_blink`；ChatGPT / Claude 只有 idle / happy / cheer；`_current_expr()` 决定。
- **反应引擎**（`_auto_expr`）：kpm≥300 `proud`、≥420 `cheer`；10 秒退格≥10 `pout`；同键 3 秒≥6 `sulk`；3 秒点击≥6 `surprised`；5 秒滚轮≥12 `orb`；Ctrl+C/V `smug`；3 秒≥6 键 `sing`；悬停 2 秒 `shy`、6 秒 `blush`；无输入 60 秒 `drowsy`、5 分钟 `sleepy`、15 分钟 `sleep`。
- **人格**：8 个（还在热身 / 复制粘贴工程师 / 退格狂魔 / 撤销依赖症 / 深夜键盘侠 / 键盘机关枪 / 键盘马拉松 / 稳重型选手），见 `README.md`。
- **菜单**：形象（3 个）、表情（按角色过滤）、透明度、置顶、迷你、全屏自动隐藏、任务完成提醒（+ 测试提醒）、有新版本时提醒、检查更新、最近 7 天、重置、开机自启、管理员重启、退出。
- **全屏自动隐藏**（2.2）：`tick` 里每 `FS_POLL`(0.35s) 调 `is_fullscreen_app(自身 HWND)`；判定 = `SHQueryUserNotificationState` ∈ {BUSY, D3D_FULLSCREEN}，或前台窗口（取 `GA_ROOT`）用 `DwmGetWindowAttribute` 的可见边框盖满它所在的显示器，且与桌宠在**同一块屏**。`hide` = `withdraw` 两层 + 副窗口（透明度面板 / 最近 7 天），`show` = `deiconify` + 重设 topmost/alpha/geometry + `_raise`。退出全屏连确认 `FS_SHOW_POLLS`(2) 次才现身；藏起来时 `_raise()` 直接返回，否则会被 `after(100/1200)` 的 raise 提前弹出来。
- **任务完成提醒**（2.3）：右键开关 `task_notify`，默认关。开 = 起一个 `ThreadingHTTPServer` 绑 `127.0.0.1:0`，把端口 + 临时 token 同时写进 `data/task_notify.json` 和 `%APPDATA%\MousePet\task_notify.json`；关 = `shutdown()` + 删两个文件 + 清队列，不占端口。HTTP handler 只做校验和入队，Tk 主线程在 `tick` 里 `_drain_notifications()` 取事件，切表情 3 秒 + 头顶气泡 10 秒；全屏隐藏时丢弃。`_current_expr()` 里提醒表情优先于手动固定的 pose。`notify_task.py` 是通用发送端；`integrations/dsh-task-notify/` 是 DSH 插件，监听 `session/event` 的 `turn/end`，过滤子/侧/回溯会话，读 `sessionQuery.readTitle()` 拿标题。
- **更新提醒**（2.4）：右键开关 `check_updates`，默认关。开 = 启动 8 秒后 + 每 6 小时起后台线程 GET GitHub `releases/latest`（`MOUSEPET_UPDATE_URL` 可覆盖，测试用）；比较 `tag_name` 和 `__version__`，新的就入同一个通知队列，弹「↑ 有新版本 vX」气泡；气泡带 `url` 时 canvas 绑定 `<Button-1>`，点开浏览器。`update_last_notified` 记住已提醒版本，自动检查不重复；手动「检查更新…」会强制显示结果（最新 / 更新 / 失败）。全屏隐藏时同样丢弃，不弹。
- **气泡**：`_show_bubble` 白描边 + 指向桌宠的三角尾巴（`_note_tail` 决定朝上/朝下），尺寸按 `self.s` 缩放；`kind` 决定前缀（✓ / ⚠ / ↑）和表情；`url` 可点击。停留 60 秒；右上角 × 绑定 `_close_note`，点正文走 `_on_note_click`（更新气泡开链接、其余关闭）。

## 数据文件

- `data/stats.json`：按天 `{px,left,right,wheel,keys,combos,hours,kpm_peak,typing_seconds,backspace}`，保留 120 天。
- `data/config.json`：位置、透明度、`animal`、`pose`、`topmost`、`compact`、`hide_fullscreen`、`task_notify`、`check_updates`、`update_last_notified`。
- `data/task_notify.json` + `%APPDATA%\MousePet\task_notify.json`：仅提醒开关打开时存在，`{version, port, token, pid}`；关闭即删。后者给 DSH 插件做固定发现路径。
- `data/mousepet.log`：日志。
- `data/` 不进 git（个人数据）。

## 素材许可

- **代码**：MIT（`LICENSE`），仅代码。
- **大肥鱼**：YunYueSama/codex-deepseek-pet，自定义「大肥鱼项目署名许可 1.0」。
- **ChatGPT / Claude**：savanna0425/llm-pet，形象作者 ZipZipPipe，**必须署名、禁止商用**。
- 详见 `THIRD_PARTY_NOTICES.md`；项目保持免费非商业。

## 已知限制

- 仅 Windows（Win32 钩子 + Tk `-transparentcolor`）。
- UIPI：普通权限看不到管理员窗口里的输入；游戏反作弊也可能拦截。
- 全屏判定是几何 + 系统状态，不做像素级判断；带边框的「伪全屏」播放器可能认不出来。分辨率切换瞬间可能误判一次，靠退出确认兜住。
- exe 未签名，首次运行会弹 SmartScreen。
- 任务提醒只自动接了 DSH；其他工具要自己调 `notify_task.py`。桌宠全屏隐藏期间收到提醒会丢弃。
- 更新提醒只查 GitHub release，不自动下载；访问不了 GitHub 时检查会失败，不影响其他功能。默认关闭，避免桌宠默认联网。
- DSH 插件当前是本地 link，没有一键更新；npm 发布后从 registry 安装才有。发布 workflow 在 `.github/workflows/release-plugin.yml`，需要 npm 上给新包配 Trusted Publisher。
- 提醒监听是 `127.0.0.1` 随机端口 + 临时 token，不做鉴权之外的防护；token 文件在本机 `data/` 和 `%APPDATA%\MousePet\` 里。

## 待办 / 想法

- **E 彩蛋**：用户有自己的想法，还没定（打字时宠物反馈之类）。
- 任务提醒可以考虑加提示音 / 免打扰时段（现在只有视觉气泡）。
- `notify_task.py` 是通用发送端（其他脚本可选），Codex 不需要接。
- DSH 插件 npm 发布：先建 `@yangzhenchen/dsh-mousepet-notify` 并配 Trusted Publisher（workflow `release-plugin.yml`），然后 `git tag plugin-v0.1.0 && git push --tags`；之后把本机 link 安装换成 npm 安装。
- llm-pet 的 `actions.png` 16 格还没用（走路左右、单眼眨、星星等）。
- 走路 / 眨眼的逐帧动画（目前是静态帧切换）。
- 人格扩充：摸鱼选手、快捷键大师等。
- macOS 移植：CGEventTap + 辅助功能权限，圆角透明要重做。

## 版本轨迹

1.4 键盘 TOP10 → 1.5 键盘仪表盘 → 1.6 Q 版表情 → 1.7 16 表情菜单 → 1.8 真眨眼 + 文字描边 → 1.9 数据联动反应 → 2.0 三形象 → 2.1 表情菜单过滤 → 2.2 全屏自动隐藏（同屏判定 + 开关）→ 2.3 任务完成提醒（本地回环 + 气泡 + DSH 插件）→ 2.4 更新提醒（GitHub release + 可点击气泡）→ 2.5 气泡停留 1 分钟 + 手动关闭。
