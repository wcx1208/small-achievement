<div align="center">

<img src="docs/banner.png" alt="小成就 Small Achievement v1.14.0 Banner" width="100%" />

# 小成就 · Small Achievement

### 温和无压力的微习惯打卡、双轨计划排程、挂钟番茄专注与情绪成长手账

**微习惯打卡 · 双轨计划模式 · 挂钟番茄专注 · 岁月手账 · 90 天热力图 · 原画壁纸与四套图标 · 100% 本地存储**

[![Release](https://img.shields.io/github/v/release/wcx1208/small-achievement?style=for-the-badge&color=F97316&logo=github)](https://github.com/wcx1208/small-achievement/releases/latest)
[![Stars](https://img.shields.io/github/stars/wcx1208/small-achievement?style=for-the-badge&color=F59E0B&logo=github)](https://github.com/wcx1208/small-achievement)
[![Platform](https://img.shields.io/badge/Platform-Android%20APK%20%7C%20Web%20PWA-0EA5E9?style=for-the-badge&logo=android&logoColor=white)](https://github.com/wcx1208/small-achievement/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-22C55E?style=for-the-badge)](LICENSE)

[![React 18](https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=1E293B)](https://react.dev)
[![TypeScript 5.8](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Capacitor 6](https://img.shields.io/badge/Capacitor-6-119EFF?style=flat-square&logo=capacitor&logoColor=white)](https://capacitorjs.com)
[![Tests](https://img.shields.io/badge/Tests-45%20Passing-22C55E?style=flat-square&logo=vitest&logoColor=white)](#本地开发与构建)
[![Offline First](https://img.shields.io/badge/Storage-100%25%20Local%20%26%20Offline-EA580C?style=flat-square)](#隐私与开源许可)

<p>
  <a href="https://wcx1208.github.io/small-achievement/"><strong>在线体验网页版（Web PWA）</strong></a>
  |
  <a href="https://github.com/wcx1208/small-achievement/releases/tag/v1.14.0"><strong>下载 Android APK（v1.14.0）</strong></a>
  |
  <a href="#界面预览"><strong>界面预览</strong></a>
  |
  <a href="#工程与可靠性设计"><strong>工程与可靠性</strong></a>
</p>

</div>

---

「**小成就**」面向想缓解拖延、轻盈记录生活与情绪变化的个人用户。它**不催促、不惩罚、零广告、零登录**。每完成一件微小习惯、安排好未来几天、写下一段心情或完成一次专注，都会给你温柔可见的正反馈：连胜天数、成长能量、12 枚陪伴徽章、彩带与细腻触感。

**同一份 React + TypeScript 代码**同时构建 **Android 正式签名 APK** 与 **Web PWA 网页版**（首次联网打开完成缓存后即可离线使用）。全部数据仅保存在你自己的设备本地，无任何后台上传，平时自用打磨后以 MIT 协议开源分享。

---

## 界面预览

<div align="center">
<table>
  <tr>
    <td align="center" width="25%">
      <strong>今日打卡 · 暖阳浅色</strong><br/><br/>
      <img src="docs/screenshots/today-light.png" width="190" alt="今日打卡 暖阳浅色模式" />
    </td>
    <td align="center" width="25%">
      <strong>深色星愿 · 通透毛玻璃</strong><br/><br/>
      <img src="docs/screenshots/today-dark.png" width="190" alt="今日打卡 深色星愿毛玻璃" />
    </td>
    <td align="center" width="25%">
      <strong>计划模式 · 弹性与整点双轨</strong><br/><br/>
      <img src="docs/screenshots/plan-mode.png" width="190" alt="计划模式 双轨排程" />
    </td>
    <td align="center" width="25%">
      <strong>挂钟番茄 · 纯离线白噪音</strong><br/><br/>
      <img src="docs/screenshots/focus-timer.png" width="190" alt="挂钟番茄专注与白噪音" />
    </td>
  </tr>
</table>
<table>
  <tr>
    <td align="center" width="33%">
      <strong>时光手账 · 日记 / 便签 / 情绪流</strong><br/><br/>
      <img src="docs/screenshots/journal-light.png" width="220" alt="时光手账中心" />
    </td>
    <td align="center" width="33%">
      <strong>成长统计 · 90 天热力图与趋势</strong><br/><br/>
      <img src="docs/screenshots/stats-light.png" width="220" alt="成长统计 90天热力图与30天心情趋势" />
    </td>
    <td align="center" width="33%">
      <strong>我的空间 · 原画壁纸与四套图标</strong><br/><br/>
      <img src="docs/screenshots/me-icons-wallpaper.png" width="220" alt="我的空间 壁纸通透度与四套桌面图标" />
    </td>
  </tr>
</table>
</div>

---

## 核心功能一览

应用底部（及桌面侧栏）共设 **今日、计划、手账、统计、我的** 五个主入口，覆盖从日常轻打卡到长期排程与情绪复盘的完整闭环。

<table>
<tr>
<td width="50%" valign="top">

### 1.微习惯打卡与今日状态
（1）五大生活维度：健康 / 学习 / 效率 / 生活 / 身心分类管理，支持每日习惯、单次待办与习惯灵感库一键添加。
（2）轻盈回看与补签：卡片内建 5 日点阵进度，支持近 7 日历史回看与一键补签；支持归档保留历史，也支持彻底删除。
（3）元气饮水站与正反馈：置底饮水站默认 8 杯温水（2000 ml），点按即刻反馈；打卡、专注、日记、心情与饮水共同累积成长能量，驱动成长等级与 12 枚陪伴徽章解锁。

### 2.双轨计划模式（v1.14.0 新增）
（1）三视图自由切换：支持周条、月历与未来 7 天安心总览，节奏一目了然，320-360 px 窄屏已完成适配无溢出。
（2）弹性时段与精确整点双轨：既可按上午、下午、晚上、全天随时弹性安排，也可精确到小时选择快捷整点、时长并获得温柔重叠提醒；支持顺延至次日与「今日」页预览直达。
（3）长期目标与批量排程：内置长期目标卡片与进度追踪，支持一键「排进未来几天」，先预览再确认（含星期筛选、标题模板、自动防重与 `max(今天, 开始日期)` 默认起点）。

### 3.挂钟番茄专注与离线白噪音
（1）四档专注时长：5 / 15 / 25 / 45 分钟预设，可绑定任务一键联动打卡，支持精确、柔和、进度三种计时显示风格。
（2）挂钟防漂移计时：状态全局托管（切换底部标签页不中断），锁屏、后台切回按真实时间戳校准；内置纯离线合成环境白噪音（静音 / 微雨 / 暖噪 / 松风）。
（3）异常保护与预约提醒：Android APK 内调用系统 `LocalNotifications` 到点提醒，App 被强杀或超时后自动安全恢复或补结算。

</td>
<td width="50%" valign="top">

### 4.时光手账与成长统计
（1）岁月日记与往日回响：记录天气、心情与 `#标签` 检索，内置温和写作灵感条与「往日今日」回忆卡片。
（2）灵感便签与情绪流：支持置顶与关键词检索；5 档心情速记随时留存当下感受。
（3）可视化统计与本周海报：提供近 90 天打卡热力图（点击日期格查看当日快照）、近 30 天心情趋势折线与一键生成本周成长海报。

### 5.原画质壁纸与通透毛玻璃
（1）丰富内置外观：内置 8 套双主题渐变背景（晨光 / 蜜桃 / 纸笺 / 青瓷 / 松烟 / 海盐 / 暮蓝 / 星夜）与 4 张内置插画壁纸（星愿 / 花语 / 灯夜 / 霓虹），支持浅色、深色与跟随系统三态切换，首帧预渲染零闪白。
（2）IndexedDB 原画质壁纸（v1.14.0）：采用不可变 `idb://wallpaper/<id>` 引用存原图并自动回收无引用旧图；选图、裁切、导出与导入体积上限统一为 20 MiB，支持 **「原图直用（无损）」**（零二次压缩）与最高 **4096 px 高清裁切**。
（3）卡片不透明度滑杆：30%-100% 自由调节毛玻璃通透度，按需触发高斯模糊兼顾质感与文字可读性。

### 6.全端图标焕新与双端特性
（1）四套高质量主题图标（v1.14.0）：基于全新主视觉重绘 **星空月壤、晨曦暖阳、深海极光、极简月光** 四套图标。
（2）Android 原生桌面自定义：Android APK 通过 `AppHostActivity` 与 `AppIconPlugin` 支持原生切换桌面图标，并可上传相册图片一键请求创建桌面自定义图标快捷方式（ColorOS 等系统需开启「创建桌面快捷方式」权限）；同时内置 Android 原生桌面小组件。
（3）网页端即时联动：Web PWA 切换预设或相册自定义头像图标时，同步更新浏览器标签页 favicon 与应用内展示。

</td>
</tr>
</table>

---

## 工程与可靠性设计

「小成就」在视觉之外，对数据一致性、离线可用性与边界防护也做了严格工程打磨：

1.删除级联与历史净化：删除任务自动级联清理关联打卡并剥离心情与专注的悬空外键（归档则完整保留历史），防止连胜天数或完成率永久虚高；加载旧数据时自动净化历史孤儿记录。
2.备份导入与原画壁纸安全护栏：导入前严格校验日期格式、时间戳与数据结构；覆盖前弹出新旧数据条数对比确认窗，并自动把当前数据与轻量化 `idb://` 壁纸引用保存至独立安全快照；设置页随时提供一键回退到导入前数据，壁纸写入异常时显式提示用户。
3.纯粹离线与零外网依赖：使用高质量系统字体栈（无外网字体阻塞），`Service Worker` 采用同步 `waitUntil` 托管缓存写入并由构建脚本自动注入发版哈希版本号（如 `1.14.0-0a6e115b22ac84fc`）；同时支持跨标签页写锁与缺锁只读降级导出，根级 `ErrorBoundary` 支持原始 JSON 抢救下载。
4.自动化测试与真浏览器回归：通过 45/45 Node 自动化测试（覆盖统计、存储清洗、裁切几何、专注恢复、计划排程逻辑与 PWA 缓存策略）、TypeScript 严格类型检查与独立生产构建下的真实 Chrome 多视口回归验收。

---

## 快速安装与使用

### Android 客户端（推荐）
前往 [v1.14.0 Release 页面](https://github.com/wcx1208/small-achievement/releases/tag/v1.14.0) 下载正式签名安装包 [`xiaochengjiu-v1.14.0.apk`](https://github.com/wcx1208/small-achievement/releases/download/v1.14.0/xiaochengjiu-v1.14.0.apk)（`com.xiaochengjiu.app`，`versionCode 18`，体积 6,493,772 字节，SHA-256：`948A70227B50110CF27B515A9EBCFE6E96E063C9C6A7E3E8DF95A4C5E9E3163D`）。
同包名正式签名版本可直接覆盖安装，覆盖升级前建议先在应用内导出 JSON 备份。原生桌面换图标、相册桌面快捷方式、本地到点通知与桌面小组件仅 Android APK 支持。

### 网页版（Web PWA）
手机或桌面浏览器访问：[https://wcx1208.github.io/small-achievement/](https://wcx1208.github.io/small-achievement/)。
**首次联网打开完成 Service Worker 缓存后**，即可离线使用；在浏览器菜单中选择「添加到主屏幕 / 安装应用」（iOS 可用 Safari「分享 -> 添加到主屏幕」体验全屏网页版，非 iOS 原生安装包）。

> 两种形态的数据各自保存在本机，不做云端上传与自动跨端同步；跨设备迁移请通过「我的 -> 数据自主与备份 -> 导出 JSON 备份」（壁纸超限或读取异常时可跳过内嵌原图，仅导出文字与设置数据）。

---

## 本地开发与构建

```bash
# 1.安装依赖
npm install

# 2.启动本地开发服务器（已开启 --host，手机可局域网联调）
npm run dev

# 3.类型检查与 45 项自动化测试
npm run lint
npm test

# 4.构建生产静态产物与自动注入 SW 版本号
npm run build
```

### 本地 Chrome 验收

在项目根目录使用 Node 24 与已安装依赖。脚本默认使用 `C:\Program Files\Google\Chrome\Application\chrome.exe` 和 `E:\tools\browser-tools\node_modules\playwright`，也可用 `QA_CHROME` 和 `QA_PLAYWRIGHT` 指定本地路径。

```powershell
$env:npm_config_offline = 'true'
npm test
npm run lint
npm run build -- --configLoader native
if ($LASTEXITCODE -eq 0) { node scripts/browser-qa.mjs }
```

受限环境下如 esbuild 无法读取上级目录，可使用 `--configLoader native` 加载构建配置；每次改动后先重新构建再运行浏览器验收。脚本只在 `127.0.0.1` 随机端口托管生产 `dist` 与合成测试数据，覆盖 320×568、360×800、390×844、430×932、844×390 浅深双色、跨标签冲突拒绝、真实 IndexedDB 与 Service Worker 离线重启恢复。

### 打包签名 Android APK

环境要求：JDK 17 + Android SDK + Gradle 8.x（项目构建目录路径请勿包含中文或空格）。

```bash
npm run build
npx cap sync android
cd android
gradle :app:assembleRelease
# 产物位于：android/app/build/outputs/apk/release/app-release.apk
```

签名密钥配置于 `android/keystore.properties`（本文件与 `.keystore` 密钥文件均在 `.gitignore` 中忽略，不会上传仓库）。

---

## 目录结构

```text
small-achievement/
├─ src/
│  ├─ storage/          # 存储清洗与安全快照（index.ts / storage.test.ts）+ IndexedDB 原画壁纸（mediaStore.ts）
│  ├─ store/            # 全局 DataContext 与 FocusContext（串行写入队列 / 防抖小组件同步 / 专注边界保护）
│  ├─ data/             # 类型定义、徽章规则、鼓励语库、心情/壁纸/习惯灵感预设
│  ├─ lib/              # 日期处理、统计引擎、图片裁切几何、纯离线白噪音合成（soundscape.ts）、触感反馈与单测
│  ├─ components/       # BottomNav / CropModal / WeeklyOverview / ProgressRing / Modal / ErrorBoundary
│  ├─ features/         # 任务清单 / 双轨计划模式（plan/）/ 番茄专注 / 心情记录 / 成就激励 / 统计图表
│  ├─ pages/            # 今日（TodayPage）/ 计划（PlanPage）/ 手账（JournalPage）/ 统计（StatsPage）/ 我的（MePage）
│  └─ plugins/          # Capacitor 原生桥接（原生换图标与快捷方式 appIcon.ts / 桌面小组件 widget.ts）
├─ public/              # PWA manifest、Service Worker、四套主题图标（icons/）与内置壁纸（wallpapers/）
├─ android/             # Capacitor 安卓工程（AppHostActivity / AppIconPlugin / WidgetProvider / 本地通知）
├─ scripts/             # 全端图标生成脚本（generate-icons.py / icon-master.png）、PWA 测试与浏览器验收脚本
└─ docs/                # v1.14.0 展示横幅、界面截图与设计文档
```

---

## 隐私与开源许可

1.零遥测、零追踪、零服务器：你的习惯、计划、心情、日记与壁纸图片 100% 保存在自己的设备上。
2.本项目基于 [MIT License](LICENSE) 开源，作者以个人自用与非商业交流分享为初衷持续维护；内置部分同人插画壁纸（花语 / 灯夜）仅供个人非商业学习欣赏，请勿用于商业分发。

<div align="center">

**如果「小成就」也曾温柔陪伴过你的一天，欢迎点击右上角点亮一颗 Star 支持！**

</div>
