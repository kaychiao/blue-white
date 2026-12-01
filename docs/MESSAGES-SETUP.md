# 私密留言与官方微信提醒

## 体验

- 正常页面保留文字、心跳与图形的层级；信封入口位于短笺末尾；桌面使用居中书写面板，手机使用底部面板，避免拉长左栏。
- 提示语强调可以简单写一句，不承诺即时回复，不用未读提示向 Fred 施压。
- 手机输入字号 17px，按钮至少 44px，文字、状态和颜色同时传达结果；使用原生 dialog 管理键盘焦点与 Escape 关闭；无需额外微信登录。
- 进入专属邀请链接后，同一浏览器标签页可持续使用。普通网址也可写好后输入暗号，不需要再发新链接；暗号验证成功后直接发送原留言。

## 服务与 Secrets

继续使用现有 `blue-white-weather` Worker。新增 `MESSAGE_BOX` Durable Object（SQLite 持久化），通过 `v2-private-letters` migration 创建，不改现有 `COPY_POOL`。定时任务每五分钟同步收件人自己的微信会话上下文并检查待发队列；正常提交后立即尝试通知，alarm 作为恢复路径。

私密链接所需加密 Secret：

- `WEIXIN_CHANNEL`：JSON，含官方扫码获得的 `token`、`userId`、`origin`、`version`，已验证的 `contextToken`，收件箱用 `adminKey`、存档用 `archiveKey`。固定只向该 `userId` 发送。支持微信官方 `*.weixin.qq.com` HTTPS origin，不接受客户端指定接收方。
- `FRED_MESSAGE_INVITE`：32 字节随机数的 base64url 表示，仅用于专属留言入口。

`node scripts/prepare-message-access.mjs` 从本机 `.cache/weixin-probe/` 已验证的登录与测试会话生成 `.cache/message-access/`。里面的 `private.json`、`secret-values.json`、`links.html` 都只在本地，目录 0700、文件 0600；不会打印链接或凭据。重复执行会保留原有管理键与存档密钥。上传用 `wrangler secret bulk .cache/message-access/secret-values.json --config cloudflare/wrangler.jsonc`；文件同时包含更新后的私密 `FRED_CONTEXT`。使用项目的脱敏 CLI 包装执行，避免日志泄露。上传确认后可删临时 bulk 文件，但应妥善备份 `private.json`。

**不要直接丢弃或替换 `archiveKey`。** 旧存档必须用原密钥解密。更换微信登录可以更新其他 channel 字段，管理键、存档密钥应保留。当前没有实现存档密钥轮换迁移；Cloudflare 持久化也不等于独立备份，建议定期保存重要来信。

## 私密链接

本地 `.cache/message-access/links.html` 区分两条链接：

- Fred：`https://kaychiao.github.io/blue-white/#letter=<private invite>`。
- 自己：`https://kaychiao.github.io/blue-white/inbox.html#access=<private admin key>`。

不要把管理链接发给 Fred，也不要把任意一条链接贴到公开 README、GitHub issue 或截图里。访问键是能力凭证，持有人即可使用；不能断言拿邀请链接发送的人一定是 Fred。邀请键可以轮换，保存在标签页中的旧键随之失效。普通页面的源码只有公共 API 地址。

## 持久化、时间与可靠性

每封信有随机 UUID，原文先 AES-GCM 加密并持久化；相同 ID 和原文重试返回同一记录，不重新建立通知。每 30 秒最多一封，每小时 10 封，每上海自然日 30 封；这是专属入口的整体限制，不收集定位或浏览器指纹。未确认接收时，前端保留原文并用同一 ID 核对。网络错误不能作为“未接收”的证明。

原文不自动删除；发送完成后同样保留。所有查询都要求相应授权；Fred 只能查询自己掌握 ID 的状态，管理键才能读取原文。微信入站只用于更新本次绑定账号的会话上下文，不保存入站正文，不向任何联系人自动回复。

记录字段：

- `clientSentAt`：浏览器按下发送时的设备时间，仅作参考；偏差超过五分钟不采用。
- `createdAt`：服务端持久接收时间，是留言排序和提醒中“留言时间”的依据。
- 每次 `attempt_started` 与结果事件时间：计算排队时间、接口往返耗时。
- `firstSubmittedAt`、`lastSubmittedAt`：微信 API 请求成功返回的时间，不作为送达时间。
- `readAt`：自己点击“标为已读”的服务端时间；收到微信通知不会自动改变它。

提醒正文包含原始留言时间、本次提醒发起时间（精确到秒）和间隔秒数；重试、补发永远沿用最初留言时间。微信未提供真实送达和已读回执，因此保持“未知”。不要通过“API 已提交”推断“用户已经读到”。

明确的业务拒绝或部分 4xx 最多五次自动尝试，退避约为 1 分钟、5 分钟、15 分钟、1 小时；到上限转为需要关注。超时、连接中断、无法解析响应、5xx，以及进程在发送期间中断，可能已经送达，转为结果不明，不自动重复。原文和每次事件仍保留，管理页可核查手机后明确要求补发；可能产生重复通知，界面会解释。

## 运维与验收

- `GET /messages/health`：仅返回是否配置，无私密状态。
- `POST /messages`：专属邀请授权，接收 ID、正文、参考设备时间。
- `GET /messages/<id>`：同一邀请授权，仅返回状态和接收、通知提交时间。
- `GET /messages/admin`、`GET /messages/admin/letters`：管理授权，查看未读总数、连接状态、分页存档。
- `POST /messages/admin/read`、`/resend`：显式管理动作；补发操作有独立幂等 ID。
- `POST /messages/admin/check`：读取微信通道，不发送消息；微信会话过期时，先在 ClawBot 发一句话，再检查恢复。

测试 `node --test tests/*.test.* cloudflare/*.test.mjs`，构建 `node scripts/build-site.mjs`。构建只允许公开 HTML/assets/data，不发布私密配置或源存档。

这个功能可减少遗漏，但不能保证微信系统通知一定提醒、不会被勿扰过滤或用户一定阅读。请在微信中置顶 ClawBot，重要内容以私密收件箱的未读状态为准。后台定时任务延误、账号失效或网络故障会影响通知速度，但不应影响已经持久接收的原文回溯。

## 原网址中的暗号设置

GitHub 仓库 Settings → Secrets and variables → Actions → Variables 中设置 `FRED_MESSAGE_PASSPHRASE`。不要把实际值提交到 README、配置示例或网页。变量不是加密 Secret，仓库协作者可读取；部署脚本以环境变量接收、运行时掩码，不放入命令字符串或站点产物。更新变量后手动运行一次现有 Pages 工作流即可，不必重新部署 Worker。

Actions build job 开启 `id-token: write`，通过 GitHub OIDC 向 `/messages/settings` 证明身份。Worker 固定核验 GitHub 公钥签名、issuer、audience、仓库和所有者的不可变 ID、main 分支、部署工作流、GitHub 托管 runner、事件与有效期；此权限只能更新暗号，不能读取或发送来信。无需在 GitHub 保存长期同步凭据。服务端持久化 SHA-256 摘要；摘要不向客户端返回。

`POST /messages/unlock` 服务端校验暗号，按哈希后的来源 IP 每 15 分钟最多 5 次，整体每小时 100 次。存储不保留原始 IP 或输入内容。返回 HMAC 短期发送凭证（当前及上一 UTC 日有效），仅保存到当前标签页 sessionStorage；不返回原有长期邀请凭证，不能读取收件箱。更改暗号使旧暗号生成的短期凭证失效，旧邀请链接仍兼容。暗号可被知情者共享，不等于身份认证。

暗号框不提示生日、字符位数或格式；关闭、返回输入及验证失败保留当前页面草稿，点击发送后，验证成功即发送原留言；返回输入或关闭面板会取消本次发送意图。草稿没有写入本地持久存储，关闭标签页后可能丢失。`GET /messages/access` 仅验证发送权限，不返回存档。所有暗号和访问请求禁用缓存。

留言经服务端确认持久收下后，自动关闭书写面板，页面底部显示「心意已送达，想你，Fred。」约 6 秒。此处指已进入私密收件箱，不代表微信实际送达或已读；未确认接收、暗号错误及发送失败时保持面板与原文。
