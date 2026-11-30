# 天气与按需AI短笺 Worker

Worker 地址：`https://blue-white-weather.kaychiao216.workers.dev`。

`/health` 检查部署和配置状态，不请求和风；`/weather` 查询上海实时观测与逐小时降水概率。同一边缘节点缓存 5 分钟，不依赖 GitHub Actions 发布时间。只查询固定上海坐标，不接受调用者指定上游地址或任意地点。

## 控制台配置

进入 Workers & Pages → blue-white-weather → Settings → Variables and Secrets，添加：

| 名称 | 类型 | 值 |
| --- | --- | --- |
| QWEATHER_API_KEY | Secret | 现有和风 API Key，由本人输入 |
| QWEATHER_API_HOST | Text 或 Secret | 和风控制台分配的 API Host，仅域名，不带 https:// 或路径 |

这两个值与 GitHub Actions 中对应的 Secrets 内容相同，但需要在 Cloudflare 单独配置。密钥不进入源码、Git 或浏览器。上传的 `worker.mjs` 不含任何密钥。

设置后部署，再访问 `/health`：`configured: true` 表示配置格式齐全；真正的鉴权及天气结果要访问 `/weather` 验证。`configured: false` 时 `/weather` 返回 503。上游失败返回 502 及经过白名单限制的故障阶段、HTTP 状态或校验分类，不回传上游响应、域名或密钥。缓存读写失败不会丢弃已成功查询的天气。

## 部署与测试

当前Worker含有多个模块和Durable Object类，不能只粘贴入口 `worker.mjs`。请在本人完成Wrangler授权后，从仓库根目录部署；配置中的SQLite迁移会创建 `CopyPool` 并绑定为 `COPY_POOL`：

```sh
npx wrangler deploy --config cloudflare/wrangler.jsonc
```

本地自动化检查（使用模拟上游，不消耗和风额度）：

```sh
node --test cloudflare/worker.test.mjs
```

实际部署后：

```sh
curl https://blue-white-weather.kaychiao216.workers.dev/health
curl https://blue-white-weather.kaychiao216.workers.dev/weather
```

默认允许 GitHub Pages 和 localhost:8000 的浏览器跨域请求。CORS 不是接口鉴权；公开接口仍可被非浏览器调用。固定地点和 5 分钟边缘缓存用于减少上游查询，和风配额仍应在其控制台管理。Worker 不读取定位，不打印请求内容或密钥。

前端接口地址在 `data/weather-config.js`。打开页面请求实时接口，前台每 5 分钟查询，手动刷新实际请求；切回标签页时距上次查询超过 1 分钟则更新。接口失败时展示最近有效观测或发布快照，并标明备用状态。

Wrangler 配置启用了 `keep_vars: true`，避免后续命令行部署清除你在控制台保存的 Host 等变量；密钥仍应使用 Secret 类型。


## AI短笺与持久去重

`/copy` 使用同一Worker中的 `CopyPool` Durable Object，为所有访问者共享按需生成的短笺，90分钟内复用一批。实时服务没有定时器或Cron在无人浏览时生成；配置就绪后Actions自动停用原每日生成，配置未就绪时保留原流程过渡。SQLite存储近7天成功批次，重复与明显相似内容不进入新库存；多次并发请求共享一次任务。它与天气的5分钟边缘缓存互相独立。

现在只需两个Secret：`GEMINI_API_KEY` 和 `FRED_CONTEXT`。后者将原来的三份Fred资料合并成一个JSON，根字段为 `profile`、`recent`、`preferences`，分别放原变量的JSON对象（不要再次转成带引号的字符串）。完整资料在本地 `content/fred-context.json` 维护。Cloudflare单个变量限制5 KB，添加前运行 `node scripts/export-fred-context.mjs`，复制生成的本地 `content/fred-context.cloudflare.json` 全文作为Secret值。不要直接复制可能超限的完整档案。导出仅去掉维护说明、未参与生成的历史备注和重复写作规则，保留人物事实、称呼、当前近况及饮食/游玩偏好；完整原文件不变。仅将Secrets放在GitHub不能供Cloudflare读取。旧的三个变量仍兼容；配置了 `FRED_CONTEXT` 后以合并配置为准，不再混入旧值。新版部署、合并资料验证成功后，可以删除旧三项。默认模型为 `gemini-2.5-flash`，可用Text变量 `GEMINI_MODEL` 指定。私密资料不会写入已生成历史或浏览器；生成的文字公开展示。

`COPY_POOL` 必须是Durable Object绑定，不能添加成同名Text变量。配置已在 `wrangler.jsonc` 中：

```json
{
  "durable_objects": {"bindings":[{"name":"COPY_POOL","class_name":"CopyPool"}]},
  "migrations": [{"tag":"v1-copy-pool","new_sqlite_classes":["CopyPool"]}]
}
```

先在本地验证打包，不改变线上服务：

```sh
node scripts/sync-copy-style.mjs
npx wrangler deploy --config cloudflare/wrangler.jsonc --dry-run --outdir /tmp/blue-white-worker-build
```

然后部署，保留已有天气Secrets；Wrangler配置的 `keep_vars:true` 保留控制台变量。Secrets由Cloudflare保存，不应放入wrangler文件、命令参数、源码或聊天。

```sh
npx wrangler deploy --config cloudflare/wrangler.jsonc
```

检查 `/copy/health` 的配置是否齐全，再打开 `/copy` 验证真实生成。第一次生成包含初稿和审校，必要时再定点修复一次，可能需要数分钟；页面已有内容会继续展示。失败后10分钟冷却（生成策略修复版本允许补测一次）、每天最多16次生成尝试，参数不能绕过这个限制。设置无效时只返回通用错误，不回传配置或模型原始响应。

SQLite Durable Objects可用于Workers Free，但额度与Google API额度分别计算，参见[Cloudflare官方计费说明](https://developers.cloudflare.com/durable-objects/platform/pricing/)。完整生成规则、生日日期、月相精度与去重边界见[AI短笺配置](../docs/AI-SETUP.md)。
