# ToonFlow + ComfyUI MiniMax H3 服务器部署指南

本文档适用于以下部署环境：

- ToonFlow 安装包：`/ssd/lc/toonflow-h3.tar.gz`
- ToonFlow 安装目录：`/ssd/lc/Toonflow-app`
- ComfyUI 地址：`http://127.0.0.1:8182`
- ToonFlow 服务端口：`10588`
- 操作系统：Linux（Ubuntu/Debian）
- 进程管理：PM2

> 本文中的命令均在服务器终端中执行。若当前账号无安装权限，请在系统安装命令前保留 `sudo`。

## 1. 检查安装包

```bash
cd /ssd/lc
ls -lh /ssd/lc/toonflow-h3.tar.gz
```

确认能够看到文件大小，并确保安装包不是 0 字节。

可选：先检查压缩包是否完整。

```bash
tar -tzf /ssd/lc/toonflow-h3.tar.gz >/dev/null && echo "安装包检查通过"
```

## 2. 解压 ToonFlow

如果是第一次部署：

```bash
mkdir -p /ssd/lc/Toonflow-app
tar -xzf /ssd/lc/toonflow-h3.tar.gz -C /ssd/lc/Toonflow-app
cd /ssd/lc/Toonflow-app
```

检查项目文件：

```bash
ls -la
test -f package.json && echo "package.json 存在"
test -f data/vendor/comfyui.ts && echo "H3 适配器存在"
test -f data/modelPrompt/video/h3ComfyuiVideoMode.md && echo "H3 提示词模板存在"
```

如果 `package.json` 位于多套了一层的目录中，例如：

```text
/ssd/lc/Toonflow-app/Toonflow-app/package.json
```

则后续所有命令应在实际包含 `package.json` 的目录执行。

## 3. 安装系统依赖

```bash
sudo apt update
sudo apt install -y git curl build-essential python3 make g++
```

这些编译工具用于安装 `better-sqlite3`、`sharp` 等 Node.js 原生依赖。

## 4. 安装 Node.js 24

先检查现有版本：

```bash
node -v
npm -v
```

如果 Node.js 不存在或低于 24，使用 NVM 安装：

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
source ~/.bashrc
nvm install 24
nvm use 24
nvm alias default 24
```

再次确认：

```bash
node -v
npm -v
```

安装 Yarn 和 PM2：

```bash
npm install -g yarn pm2
yarn -v
pm2 -v
```

## 5. 安装项目依赖

```bash
cd /ssd/lc/Toonflow-app
yarn install
```

如果下载速度较慢，可临时使用国内镜像：

```bash
yarn config set registry https://registry.npmmirror.com
yarn install
```

如果出现 `better-sqlite3` 原生模块错误：

```bash
cd /ssd/lc/Toonflow-app
npm rebuild better-sqlite3 --build-from-source
```

## 6. 构建生产版本

```bash
cd /ssd/lc/Toonflow-app
yarn vendor2json
yarn build
```

检查构建产物：

```bash
test -f data/serve/app.js && echo "后端构建成功"
test -f data/web/index.html && echo "前端页面存在"
```

执行类型检查：

```bash
yarn lint
```

## 7. 检查 ComfyUI H3

因为 ToonFlow 和 ComfyUI 位于同一台服务器，优先使用内部地址：

```text
http://127.0.0.1:8182
```

检查 ComfyUI：

```bash
curl -s http://127.0.0.1:8182/system_stats | head -c 500
echo
```

如果返回 JSON，说明连接正常。

如果 `127.0.0.1` 无法连接，再尝试服务器局域网地址：

```bash
curl -s http://10.20.1.120:8182/system_stats | head -c 500
echo
```

检查 H3 模型文件：

```bash
ls -lh /ssd/lc/ComfyUI/models/diffusion_models/ | grep -i minimax_h3
ls -lh /ssd/lc/ComfyUI/models/text_encoders/ | grep -Ei 'minimax_h3|qwen3vl'
ls -lh /ssd/lc/ComfyUI/models/vae/ | grep -i minimax_h3
```

## 8. 首次手工启动 ToonFlow

先确保端口未被其他进程占用：

```bash
ss -lntp | grep ':10588' || true
```

启动测试：

```bash
cd /ssd/lc/Toonflow-app
NODE_ENV=prod \
OSSURL=http://10.20.1.120:10588/ \
node data/serve/app.js
```

保持终端运行，另外打开一个终端进行测试：

```bash
curl -I http://127.0.0.1:10588/
curl -I http://10.20.1.120:10588/
```

浏览器访问：

```text
http://10.20.1.120:10588
```

如果首页未自动打开，尝试：

```text
http://10.20.1.120:10588/index.html
```

测试完成后，在启动 ToonFlow 的终端按 `Ctrl+C` 停止。

## 9. 使用 PM2 后台运行

> ToonFlow 使用 SQLite 数据库，只启动一个 PM2 实例，不要使用 cluster/max 多实例模式。

```bash
cd /ssd/lc/Toonflow-app
NODE_ENV=prod \
OSSURL=http://10.20.1.120:10588/ \
pm2 start data/serve/app.js --name toonflow --time
```

查看运行状态：

```bash
pm2 status
pm2 logs toonflow --lines 100
```

测试服务：

```bash
curl -I http://127.0.0.1:10588/
```

设置开机启动：

```bash
pm2 save
pm2 startup
```

`pm2 startup` 会输出一条以 `sudo` 开头的命令。复制并执行该命令，然后再次保存：

```bash
pm2 save
```

常用管理命令：

```bash
pm2 status
pm2 logs toonflow
pm2 restart toonflow
pm2 stop toonflow
pm2 delete toonflow
```

## 10. 开放访问端口

如果服务器使用 UFW，并且只允许当前局域网访问：

```bash
sudo ufw allow from 10.20.1.0/24 to any port 10588 proto tcp
sudo ufw status
```

如需允许所有能够访问该服务器的网络来源：

```bash
sudo ufw allow 10588/tcp
sudo ufw status
```

> `10.20.1.120` 是私有网络地址，互联网用户不能直接访问。公网使用时还需要公网 IP、VPN、安全隧道或反向代理，并建议配置 HTTPS。

## 11. 配置 ToonFlow 的 ComfyUI H3

浏览器打开：

```text
http://10.20.1.120:10588
```

依次进入：

```text
设置 → 模型服务 → ComfyUI Local (H3)
```

启用供应商，并填写：

### ComfyUI 地址

优先填写：

```text
http://127.0.0.1:8182
```

如果 ToonFlow 无法通过该地址访问，再填写：

```text
http://10.20.1.120:8182
```

### API Workflow JSON

粘贴已经导出的 H3 I2V API JSON。服务器上现有文件可先查看：

```bash
ls -lh /ssd/lc/minimax_h3_i2v_api.json
```

复制 JSON 内容：

```bash
cat /ssd/lc/minimax_h3_i2v_api.json
```

### 节点映射 JSON

```json
{
  "prompt": "105:104.prompt",
  "firstImage": "114.image",
  "width": "105:104.width",
  "height": "105:104.height",
  "frames": "105:104.length",
  "fps": "105:91.fps",
  "seed": "105:15.noise_seed"
}
```

### 其他配置

```text
默认 FPS：24
认证令牌：留空
API Workflow JSON 地址：留空（已经直接粘贴 JSON 时）
```

项目视频模型选择：

```text
ComfyUI Local (H3) → H3 Local Video
```

视频模式选择：

```text
单图
```

首次测试建议：

```text
比例：16:9
分辨率：720p
时长：5 秒
```

适配器会转换为 H3 原生参数：

```text
1344 × 768
124 帧
24 FPS
```

## 12. 数据目录和备份

ToonFlow 的数据库和生成资产位于：

```text
/ssd/lc/Toonflow-app/data/
```

数据库文件：

```text
/ssd/lc/Toonflow-app/data/db2.sqlite
```

备份前先停止 ToonFlow，避免复制正在写入的 SQLite 数据库：

```bash
pm2 stop toonflow
tar -czf /ssd/lc/toonflow-data-$(date +%Y%m%d-%H%M%S).tar.gz \
  -C /ssd/lc/Toonflow-app data
pm2 start toonflow
```

## 13. 常见错误处理

### 端口被占用

错误包含：

```text
EADDRINUSE 10588
```

检查占用：

```bash
ss -lntp | grep ':10588'
pm2 status
```

如果已经由 PM2 启动，不要重复运行 `node data/serve/app.js`。

### better-sqlite3 加载失败

```bash
cd /ssd/lc/Toonflow-app
npm rebuild better-sqlite3 --build-from-source
pm2 restart toonflow
```

### 浏览器无法访问 ToonFlow

```bash
pm2 status
pm2 logs toonflow --lines 100
ss -lntp | grep ':10588'
curl -I http://127.0.0.1:10588/
sudo ufw status
```

### ToonFlow 无法连接 ComfyUI

```bash
curl http://127.0.0.1:8182/system_stats
curl http://10.20.1.120:8182/system_stats
```

将能够返回 JSON 的地址填写到 ToonFlow。

### H3 出现 latent shape 错误

确认使用当前项目中的最新版适配器，并重新构建：

```bash
cd /ssd/lc/Toonflow-app
yarn vendor2json
yarn build
pm2 restart toonflow
```

H3 横屏 720p 应实际传入 `1344×768`，5 秒应传入 `124` 帧。

### H3 使用了工作流中的旧测试图片

确认：

- 项目视频模式选择“单图”；
- 分镜已经生成图片；
- 生成视频时选择了对应分镜图；
- 节点映射包含 `"firstImage": "114.image"`。

## 14. 更新部署

上传并覆盖新版本代码后执行：

```bash
cd /ssd/lc/Toonflow-app
yarn install
yarn vendor2json
yarn build
pm2 restart toonflow
pm2 logs toonflow --lines 100
```

## 15. 安全提醒

1. 第一次登录后立即修改默认管理员密码。
2. 不要把未加认证的 `10588` 和 ComfyUI `8182` 直接暴露到公网。
3. 公网部署建议使用 Nginx、HTTPS 和访问控制。
4. 定期备份 `data` 目录。
5. 不要启动多个 ToonFlow 实例同时写入同一个 SQLite 数据库。
