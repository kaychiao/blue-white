# AI短笺：按需生成与去重

## 现在怎样生成

网页仍每 **520秒**换一封完整短笺。Cloudflare Worker的 `/copy` 在有人打开或浏览网页时检查库存；同一批生成满 **90分钟**后，才为下次阅读补充 **12封**。所有访问者共享库存，首次请求并发到来时只生成一次。页面隐藏时不轮询，没有定时生成任务；已开始的请求可以继续完成。

浏览器先用已有库存，补充不会打断正在阅读的短笺。12封约可读104分钟，90分钟的提前补充留出时间。快速手动换句可能提前用完；这时保留当前文字，按钮显示“等下一封新的短笺”，不会循环旧文。

GitHub Pages继续托管网页。Actions在实时Worker配置就绪后不再每天调用Gemini，只打包页面与天气快照；实时生成由Worker负责。因此，**仅配置GitHub Secrets还不足以启用实时生成**。

## Cloudflare配置

在现有 `blue-white-weather` Worker的 Settings → Variables and Secrets 中，只需配置两个Secret：

| 名称 | 内容 |
| --- | --- |
| `GEMINI_API_KEY` | Google AI Studio API key |
| `FRED_CONTEXT` | 合并的Fred资料JSON，包含 `profile`、`recent`、`preferences` 三个对象 |

结构如下，原来三份变量的JSON对象直接放进对应字段，不需要额外转义或套一层引号：

```json
{
  "profile": {"recipient":"Fred"},
  "recent": {"events":[],"plans":[]},
  "preferences": {
    "outingPreferences": [],
    "foodPreferences": [],
    "currentContext": []
  }
}
```

Cloudflare单个变量（包括Secret）上限5 KB，完整本地档案可能超过限制。上传前执行：

```sh
node scripts/export-fred-context.mjs
```

将生成的 **`content/fred-context.cloudflare.json`** 全文填入 `FRED_CONTEXT`，类型选 **Secret**。导出使用UTF-8字节数检查，超过4800字节就停止，留出余量；只去掉维护说明、未用于生成的历史备注和重复写作规则，人物事实、称呼、当前近况与偏好均保留。完整原档案不变，新文件同样被Git忽略、权限仅本人读写。官方限制见[Cloudflare Limits](https://developers.cloudflare.com/workers/platform/limits/#environment-variables)。

本地已创建 `content/fred-context.json`，偏好部分已从已有私密文件合并。由于GitHub已保存的Secret不能反向读取，旧 `FRED_PROFILE`、`FRED_RECENT` 若含有其他资料，请将它们的原始JSON对象分别填入 `profile`、`recent`。这个合并文件被Git忽略，不随站点发布。

**兼容迁移**：没有 `FRED_CONTEXT` 时继续读取旧三项；有合并配置时只读合并配置，省略的 recent/preferences 使用空值，不从旧变量混入过期资料。合并JSON有误时直接判为配置错误，不偷偷切回旧资料。新版Worker部署且验证成功后，旧 `FRED_PROFILE`、`FRED_RECENT`、`FRED_PREFERENCES` 都可以删除。GitHub Actions同样支持 `FRED_CONTEXT` Secret。

可选Text变量：`GEMINI_MODEL`（默认 `gemini-2.5-flash`）、`AI_ACTIVITY_SEARCH=false`（关闭活动检索）。模型、Gemini API与Google Search的可用性、额度和计费取决于Google账户，参见[官方检索说明](https://ai.google.dev/gemini-api/docs/google-search)。

还需要一个**Durable Object绑定**：`COPY_POOL` → `CopyPool` 类，使用SQLite存储。它不是普通Text变量。仓库的 `cloudflare/wrangler.jsonc` 已声明绑定和迁移，运行Wrangler部署会创建它。部署方法见[Worker说明](../cloudflare/README.md)。所有生成后的历史记录留在这个对象中，密钥和原始背景不写入历史。

部署后访问：

- `/copy/health`：只检查配置存在与否，不调用AI；`configured:true` 不代表Google鉴权已通过。
- `/copy`：实际取得/生成短笺，首次请求可能耗时，后续90分钟内复用同一批。

前端公开地址在 `data/copy-config.js`，不含密钥。跨域白名单与天气接口相同。公开接口不接受自定义提示词、强制生成参数或外部地址；失败后10分钟内不再次调用模型（部署修复了生成策略时允许一次补测），每个上海日期最多24次生成尝试。CORS不是用户鉴权，外部请求仍可能消耗共享额度。

## 去重的范围

- **生成端近7天**：保存所有成功批次，检查标题、正文、落款、短句和随想。忽略大小写、标点与空格后的原句重复会被拒绝；字符二元组相似度也会拦截只改几个词的标题或正文。同批也做同样检查。
- **最多三次模型请求**：初稿和审校各最多60秒；审校仍不合格时，只针对问题条目修复一次（最多45秒）。最终仍重复或不完整则不接受。HTTP失败不重试。
- **浏览器近7天**：记录已读句子，整批依次取未读内容；刷新后保留，同源标签页读取同一份记录。不会用完一轮就清空记录。
- **失效或接口故障**：保留正在看的短笺，不主动重放旧文。历史批次只在生成当天上海日期有效，跨天不再选用。

这不是“所有意思永远不重复”的保证：相似度规则无法识别全部语义近似，7天以后允许再次使用较早的表达；清除浏览器数据、不同设备或禁止持久存储时，也没有共同的个人已读记录。存储被禁用时仍保留本次页面会话的已读记录。

模型提示只携带近期60封全文及更早标题，降低上下文开销；实际服务端校验仍覆盖近7天全部记录。无法通过去重时宁可暂不换句。

## 综合生成依据

- 上海当地日期、星期、工作日或周末。周末按周六/日判断，暂未识别法定调休。
- 上海天气：只接受90分钟以内的观测，参考体感温度、风和未来6小时降水概率。天气不适合时优先室内或休息；文案只写条件式建议，不把生成时观测写成全天实况。网页天气组件仍独立刷新。
- 当天出门计划与个人偏好：未定时不假定出门；在家休息时不劝出门。拍照和散步建议应轻松、少安排地点、能随时歇脚。
- 当天仍有效的上海活动：用现有Gemini key调用Google Search，优先官方来源；日期覆盖当天且活动名称有搜索引用支持才接受。检索只发送城市和日期，不发送私人背景。活动和来源可在短笺下方展开，开放时间与预约以主办方为准。单日结果复用，天气变化仍重新筛选；没有可靠结果就不编活动。
- 元旦、情人节、520、平安夜、圣诞节、岁末；农历春节、元宵、七夕和中秋。闰月不误认成节日。不凭空加入流星雨、月食或特殊天象。
- 月相：按平均朔望月估算渐盈、渐亏、新月附近和接近满月，可能与精确天文时刻相差约1至2天。只作浪漫的写作依据，不宣称准确满月时刻，也不保证上海可见。参考基准：[NASA新月表](https://eclipse.gsfc.nasa.gov/phase/phases1901.html)、[USNO历书补充](https://aa.usno.navy.mil/downloads/c15_usb_online.pdf)。
- 季节：只用作氛围，不把“秋季”推断成当天一定落叶或降温。

一封短笺只选一个小线索，不堆砌所有依据；没有特殊事件时，普通的想念也可以是主题。

## Fred的生日：每年12月12日

| 日期 | 写法 |
| --- | --- |
| 12月9–11日 | 轻轻期待，最多4封涉及生日，不提前说“今天生日” |
| **12月12日** | 生日为主，至少8封生日短笺；不猜年龄、不虚构礼物或已约好的庆祝 |
| 12月13–15日 | 保留对新一岁的祝愿，最多3封提生日，不继续称当天为生日 |
| 其他日期 | 日常文案，不做漫长倒计时 |

生日优先于普通周末主题，前后几天的短笺眉题也会变化。生日当天保留节日图形，但优先展示AI短笺，固定节日模板不再覆盖AI内容。生日公开配置在 `data/holiday-config.js`，生成判断在 `lib/copy/romantic-context.mjs`；修改日期时需要同时调整两处。

## 私密资料格式

`FRED_CONTEXT.recent`（原 `FRED_RECENT`）：事件日期为实际发生日，expires是最后可引用日期；过去的事只写“那次”“之前”，不擅自改成昨晚或昨天。

```json
{
  "events": [{"date":"2026-11-30","expires":"2026-12-07","fact":"实际发生的近况"}],
  "plans": [{"date":"2026-12-05","mode":"undecided","note":"还没确定周末安排"}]
}
```

plans可省略，每天最多一条，mode支持 `undecided`、`outdoor`、`indoor`、`rest`。不从过去的出游经历推断今天要出去。

`FRED_CONTEXT.preferences`（原 `FRED_PREFERENCES`）：

```json
{
  "outingPreferences": ["喜欢轻松短程的散步，可以随时歇脚"],
  "foodPreferences": ["按实际填写喜欢的餐食和餐厅"],
  "currentContext": [{"date":"2026-11-30","expires":"2026-12-14","fact":"近期可能较忙，但依然想念；不承诺具体见面时间"}]
}
```

本地合并资料保存在被Git忽略的 `content/fred-context.json`；旧 `content/preferences.json` 仍为旧配置的兼容备用文件。短期陪伴近况到期后不再发送给模型；不把“可能忙”改成确定失约，不把想陪他吃饭写成已约好。不把近况、生日或任何背景推断为关系已经确定。

## 本地与维护

- `content/style.md` 调整写作风格，之后运行 `node scripts/sync-copy-style.mjs` 同步Worker使用的模块。
- `node scripts/generate-copy.mjs` 可使用本地环境变量生成一次，保留 `.cache/copy-history.json` 中的7天历史；环境变量优先；没有新旧资料环境变量时读取本地合并文件，仍兼容旧偏好文件。
- `COPY_RUNTIME_ENABLED=true` 时构建脚本不会调用Gemini。Actions使用 `auto`，先检查固定Worker的 `/copy/health`；配置就绪后停用每日生成，未就绪时保留原有每日/手动生成作为过渡，避免提前停掉现有AI内容。健康检查失败时也可能触发这份过渡逻辑。
- 本地、Actions和Worker历史相互独立。线上按需生成以Worker持久历史为准，浏览器另有已读检查。
- 人工备用库在 `data/daily-copy.js`，周末与工作日不同；不将备用文案称为AI生成。
- 原始资料、密钥、`content/`、`lib/`、`cloudflare/` 不随静态网页发布；生成后的短笺和活动线索会公开展示。


## 时段校验（策略第6版）

日期之外，还会传入上海当前小时、分钟与时段。清晨05–08、上午08–12、午间12–14、下午14–17、傍晚17–20、夜晚20–23、其余为深夜。模型的每个展示字段都检查时段：上午不能出现夜幕降临、秋夜、晚安、忙了一天等环境/经历表述；晚上不能写早安、清晨或午后。

每批携带 `slotKey` 和 `expiresAt`，到下一个时段立即失效，即便还不足90分钟，也不会继续复用。时段改变后，服务端、浏览器缓存、上次阅读恢复和人工备用内容使用同一套判断；页面保持打开或从后台返回，也会检查边界。第5版及更早的整日AI缓存不再使用。无合适短笺时显示不带时段断言的等待文字，不保留错误的夜晚内容。

为容纳时段切换带来的正常补充，每个上海日期最多24次生成尝试；访客仍不能传入强制生成参数或自定义提示。生成过程中跨过时段边界的批次不会发布。
