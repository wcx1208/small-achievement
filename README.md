<div align="center">

<img src="docs/banner.png" alt="小成就 Small Achievement Banner" width="100%" />

# 小成就 🍊 · Small Achievement

### _温和无压力的微习惯打卡、挂钟番茄专注与情绪成长手账_

**打卡 · 番茄专注 · 岁月日记 · 灵感便签 · 成长统计 · 100% 本地离线存本机**

[![Release](https://img.shields.io/github/v/release/wcx1208/small-achievement?style=for-the-badge&color=F97316&logo=github)](https://github.com/wcx1208/small-achievement/releases/latest)
[![Stars](https://img.shields.io/github/stars/wcx1208/small-achievement?style=for-the-badge&color=F59E0B&logo=github)](https://github.com/wcx1208/small-achievement/stargazers)
[![Platform](https://img.shields.io/badge/Platform-Android%20APK%20%7C%20Web%20PWA-0EA5E9?style=for-the-badge&logo=android&logoColor=white)](https://github.com/wcx1208/small-achievement/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-22C55E?style=for-the-badge)](LICENSE)

[![React 18](https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=1E293B)](https://react.dev)
[![TypeScript 5.8](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Capacitor 6](https://img.shields.io/badge/Capacitor-6-119EFF?style=flat-square&logo=capacitor&logoColor=white)](https://capacitorjs.com)
[![Tests](https://img.shields.io/badge/Tests-19%20Passing-22C55E?style=flat-square&logo=vitest&logoColor=white)](#%E6%9C%AC%E5%9C%B0%E5%BC%80%E5%8F%91%E4%B8%8E%E6%9E%84%E5%BB%BA)
[![Offline First](https://img.shields.io/badge/Storage-100%25%20Local%20%26%20Offline-EA580C?style=flat-square)](#%E9%9A%90%E7%A7%81%E4%B8%8E%E6%95%B0%E6%8D%AE%E8%87%AA%E4%B8%BB)

<p>
  <a href="https://wcx1208.github.io/small-achievement/"><strong>🌐 在线体验网页版（PWA）</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/wcx1208/small-achievement/releases/latest"><strong>📦 下载 Android APK（v1.13.0）</strong></a>
  &nbsp;·&nbsp;
  <a href="#-%E7%95%8C%E9%9D%A2%E9%A2%84%E8%A7%88"><strong>📱 界面预览</strong></a>
  &nbsp;·&nbsp;
  <a href="#-%E5%B7%A5%E7%A8%8B%E4%B8%8E%E5%8F%AF%E9%9D%A0%E6%80%A7%E8%AE%BE%E8%AE%A1"><strong>🛡 工程与可靠性</strong></a>
</p>

</div>

---

「**小成就**」面向想缓解拖延、轻盈记录生活与情绪变化的个人用户。它**不催促、不惩罚、不制造连续打卡焦虑**——每完成一件微小习惯、写下一段心情或完成一次专注，都会给你温柔可见的正反馈：**连胜天数、成长能量、12 枚徽章、彩带与细腻触感**。

**同一份 React + TypeScript 代码**同时构建 **Android 原生封装 APK** 与 **可离线安装的 PWA 网页版**，全部数据仅保存在你自己的设备本地，无任何后台上传。

---

## 📱 界面预览

<div align="center">
<table>
  <tr>
    <td align="center" width="33%">
      <strong>☀️ 今日打卡 · 暖阳浅色</strong><br/><br/>
      <img src="docs/screenshots/today-light.png" width="230" alt="今日打卡 浅色模式" />
    </td>
    <td align="center" width="33%">
      <strong>🌙 深色通透磨砂 · 内置灯夜壁纸</strong><br/><br/>
      <img src="docs/screenshots/today-dark.png" width="230" alt="今日打卡 深色模式 内置壁纸" />
    </td>
    <td align="center" width="33%">
      <strong>🎨 壁纸与外观自定义 · 卡片通透度</strong><br/><br/>
      <img src="docs/screenshots/me-ff7.png" width="230" alt="我的空间 主题壁纸与通透度调节" />
    </td>
  </tr>
</table>
<table>
  <tr>
    <td align="center" width="50%">
      <strong>📖 时光手账 · 岁月日记 / 灵感便签 / 情绪流</strong><br/><br/>
      <img src="docs/screenshots/journal-light.png" width="240" alt="手账中心" />
    </td>
    <td align="center" width="50%">
      <strong>📊 成长统计 · 90 天热力图与 30 天心情趋势</strong><br/><br/>
      <img src="docs/screenshots/stats-light.png" width="240" alt="成长统计" />
    </td>
  </tr>
</table>
</div>

---

## ✨ 核心功能一览

<table>
<tr>
<td width="50%" valign="top">

### ✅ 微习惯与待办打卡
1. 五大生活维度：健康 / 学习 / 效率 / 生活 / 身心分类管理。
2. 灵活清单流：支持每日习惯、单次待办、习惯灵感库一键添加。
3. 补卡与归档：近 7 日历史回看与一键补签；支持归档保留历史，也支持彻底删除。

### 🍅 挂钟番茄专注
1. 5 / 15 / 25 / 45 分钟四档预设，支持绑定任务一键联动打卡。
2. 挂钟防漂移计时：状态全局托管（切换底部 Tab 不中断），锁屏、后台切回自动按真实时间戳校准。
3. 异常保护与预约通知：APK 内使用系统 `LocalNotifications` 到点提醒；App 被强杀或超时后自动安全恢复或补结算。

### 🌱 成长能量与徽章墙
1. 每次打卡、专注、写日记、记心情、饮水都在累积 ⚡ 能量。
2. Lv.1 初萌新芽 → Lv.6 岁月收藏家 6 阶成长等级。
3. 12 枚陪伴式成就徽章（解锁触发彩带礼花与触感反馈）与每日成就日签卡片。

</td>
<td width="50%" valign="top">

### 📖 手账中心与心情速记
1. 岁月日记：记录晴雨微风与心情印记，内置温和写作引导模板。
2. 灵感便签：柔和糖果色卡面，支持置顶与关键词检索。
3. 情绪流 & 时光回响：5 档心情速记，随机打捞往日片段。

### 🎨 渐变毛玻璃与壁纸系统
1. 内置 **8 套双主题渐变主题**（晨光 / 蜜桃 / 奶油 / 薄荷 / 竹影 / 海盐 / 暮色 / 星夜）与 **4 张内置插画壁纸**（星愿 / 花语 / 灯夜 / 霓虹，含两张 FF7 主题高清壁纸）。
2. 自定义照片壁纸 & 应用图标：手势缩放无损裁切、照片浓度与 **卡片通透度滑杆**，按需触发高斯模糊。
3. 浅色 / 深色 / 跟随系统三态切换，首帧预渲染零闪白。

### 💧 饮水站与安卓小组件
1. 元气饮水站置底卡片：默认 8 杯温水（2000ml），点按水滴即时反馈。
2. Android 原生桌面小组件：展示今日完成度与连胜天数，按数据变更防抖同步。

</td>
</tr>
</table>

---

## 🛡 工程与可靠性设计

「小成就」不仅关注界面温柔好看，更在数据一致性、离线可用性与边界防护上做了严格工程打磨：

1. **删除级联与历史净化**：删除任务自动级联清理关联打卡并剥离心情/专注悬空外键（归档则完整保留历史），防止连胜天数或完成率永久虚高；加载旧数据时自动净化历史孤儿记录。
2. **备份导入三道安全护栏**：
   * 导入前严格预检日期格式与时间戳合法性，拒绝脏数据污染本地库。
   * 覆盖前弹出**新旧数据条数对比确认窗**，并自动把当前数据备份至独立安全快照。
   * 设置页随时提供**一键回退到导入前数据**，并实时展示本机 5MB 存储分项占用进度条。
3. **纯粹离线与零外部依赖**：使用高质量系统字体栈（无外网字体阻塞），`Service Worker` 采用同步 `waitUntil` 托管缓存写入并由构建脚本自动注入发版版本号，彻底告别 PWA 缓存不更新与离线异常。

根级 `ErrorBoundary` 支持导出原始 JSON。自动化回归分为 Node 测试与独立的 Chrome 验收，后者使用生产构建和真实 Service Worker。

---

## 📥 快速安装与使用

### 📱 Android 客户端（推荐）
前往 [**Releases**](https://github.com/wcx1208/small-achievement/releases/latest) 下载最新的 `xiaochengjiu-v1.13.0.apk`（正式签名，可直接覆盖升级保留本机全部记录）。

### 🌐 网页版（PWA 离线安装）
手机或桌面浏览器访问：[**https://wcx1208.github.io/small-achievement/**](https://wcx1208.github.io/small-achievement/)  
在浏览器菜单中选择「添加到主屏幕 / 安装应用」，即可作为独立全屏 App 离线使用。

> 两种形态数据各自保存在本机；跨设备迁移请通过「我的 → 数据自主与备份 → 导出完整备份（JSON）」。

---

## 🛠 本地开发与构建

```bash
# 1. 安装依赖
npm install

# 2. 启动本地开发服务器（已开启 --host，手机可局域网联调）
npm run dev

# 3.类型检查与自动化测试
npm run lint
npm test

# 4. 构建生产静态产物与自动注入 SW 版本号
npm run build
```

### 本地 Chrome 验收

在项目根目录使用 Node 24 和已经安装的依赖。脚本默认使用 `C:\Program Files\Google\Chrome\Application\chrome.exe` 和 `E:\tools\browser-tools\node_modules\playwright`。其他本地路径可用 `QA_CHROME` 和 `QA_PLAYWRIGHT` 指定，后者指向 Playwright 包目录。无需下载浏览器或安装新依赖。

```powershell
$env:npm_config_offline = 'true'
npm test
npm run lint
npm run build -- --configLoader native
if ($LASTEXITCODE -eq 0) { node scripts/browser-qa.mjs }
```

普通环境也可使用 `npm run build`。受限环境中如 esbuild 无法读取上级目录，可使用上面的原生配置加载方式。每次改动后先重新构建，避免误测旧版 dist。

脚本只在 127.0.0.1 随机端口提供本地测试页面和构建资源。Chrome 使用沙箱和独立的临时配置目录，不连接已有浏览器。每次运行的报告、截图和测试配置保留在已忽略的 `.playwright-cli/qa-*/` 中。只使用合成数据。启动失败、未执行组、断言失败、页面异常、控制台 error 或 HTTP 错误都会使进程非零退出。检查 `report.json` 的 `ok`、`pending`、`cases`、`layouts`、`errors` 和 `screenshots`。页面未启动时，空的错误数组不能证明页面无错。

界面验收覆盖 320×568、360×800、390×844、430×932 和 844×390 的浅色与深色模式。检查四个主页面、手账三个子栏、弹窗、底栏点击区域、键盘焦点和长文本。日记灵感条使用配对的负边距和内边距。脚本实测横滑条左右边界、祖先裁切范围及首尾按钮可达性，结果见 `layouts[].strips`。只有与横滑条边界匹配的可见祖先宽度差可以排除，页面根节点和其他局部溢出仍会报错。键盘用例使用 Chrome 键盘事件，不涵盖真机输入法或 iOS 安全区。

记录验收检查日记与便签草稿跨页、刷新、快捷键保存和清空。两标签分别验证旧稿提交和写请求排队，要求拒绝冲突、保留草稿并允许核对后重试。仅在故障用例中屏蔽浏览器接口，分别检查真实 IndexedDB 事务、双锁缺失和访问受拒。无法获得写锁时，应用只读展示原有记录，支持原始数据下载和「我的」中的 JSON 导出，空库不写入示例。

每次速记保存后，脚本等待 localStorage 主记录中目标正文恰好出现一次、对应速记框清空且可用、实际卡片正文匹配。报告的 `records` 按阶段记录检查结果。双标签重试时先核对写入页，再核对另一页收到的完整记录。离线验收等待 Service Worker 接管、缓存就绪和在线日记保存成功，再关闭本地服务器并切换离线。关页重开后新增便签，再以同一临时配置重启 Chrome。两次导航都必须由 Service Worker 响应，分别与关闭前的主记录逐字比较，重启后还会检查统计图表。

2026-12-30 浏览器验收记录

修订断言前，外层真实 Chrome 报告 `qa-FyLStQ` 共95项，62项通过。33项失败中有11项为父组汇总，20项为日记和弹窗背景的4px宽度差，另两项为双标签重试和离线重开。70次布局检查均未报告底栏遮挡，页面错误为0。旧脚本关页前未核对在线日记是否写入，无法据此判定存储丢失。

修订断言后，受限 Windows 环境下 Node 24.16.0 的35项测试、类型检查与 Vite 6.4.5 原生配置加载构建通过，回环 HTTP 核对21个文件成功。Chrome 159.0.8154.113 的 GPU 子进程退出码为 `0xC0000022`，随后出现 `GPU process isn't usable`。Playwright 在15秒后报告启动超时，脚本退出码为1。五组浏览器用例仍需在可启动 Chrome 沙箱的环境中复验。

随后在本机正常权限下保留 Chrome 159 的浏览器安全沙箱，用独立空配置和合成数据完成复验：95/95 项通过（含父组汇总），五组全部执行；70 次布局检查无未解释的横向溢出或底栏遮挡，30 条横滑边界及首尾可达性检查通过。双标签冲突拒绝与重试、真实 IndexedDB、缺锁只读导出、真实 Service Worker 离线重开及 Chrome 重启后记录恢复均通过，页面错误采样为 0。此前沙箱内启动失败已由这次正常权限复验确认，不代表应用失败；仍未进行 Android/iOS 真机验收。测试截图、临时配置和报告未纳入 Git。

### 打包签名 Android APK

环境要求：JDK 17 + Android SDK + Gradle 8.x（注意项目构建目录路径请勿包含中文或空格）。

```bash
npm run build
npx cap sync android
cd android
gradle :app:assembleRelease
# 产物位于：android/app/build/outputs/apk/release/app-release.apk
```

签名密钥配置于 `android/keystore.properties`（本文件与 `.keystore` 密钥文件均在 `.gitignore` 中忽略，不会上传仓库）。

---

## 📂 目录结构

```text
small-achievement/
├─ src/
│  ├─ storage/          # 单一存储清洗入口（白名单校验 / 损坏隔离 / 导入前安全快照 / 用量统计）
│  ├─ store/            # 全局 DataContext 与 FocusContext（串行写入队列 / 防抖小组件同步 / 专注边界保护）
│  ├─ data/             # 类型定义、徽章规则、鼓励语库、心情/壁纸/习惯灵感预设
│  ├─ lib/              # 日期处理、统计引擎、图片裁切几何、触感反馈与单元测试
│  ├─ components/       # BottomNav / CropModal / WeeklyOverview / ProgressRing / ErrorBoundary
│  ├─ features/         # 任务清单 / 番茄专注 / 心情记录 / 岁月日记 / 灵感便签 / 统计图表
│  ├─ pages/            # 今日打卡 / 时光手账 / 成长统计 / 我的空间
│  └─ plugins/          # Capacitor 原生小组件桥接
├─ public/              # PWA manifest、Service Worker、内置壁纸（含花语/灯夜 FF7 高清壁纸）
├─ android/             # Capacitor 安卓工程（含桌面小组件与本地通知配置）
└─ docs/                # 展示横幅、界面截图与设计文档
```

---

## 🔒 隐私与开源许可

1. **零遥测、零追踪、零服务器**：你的习惯、心情、日记与壁纸图片 100% 保存在自己的设备上。
2. 本项目基于 [MIT License](LICENSE) 开源；内置部分同人插画壁纸（花语 / 灯夜）仅供个人非商业学习欣赏使用，请勿用于商业分发。

<div align="center">

**如果「小成就」也曾温柔陪伴过你的一天，欢迎点击右上角点亮一颗 ⭐ Star 支持！**

</div>
