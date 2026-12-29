// Auto-pick page emoji: curated candidate set + protocol clients.
// Pure logic (no Obsidian imports) so it can be unit-tested and
// driven against a mock server. The candidate set is capped under
// System One's 255-choice limit; descriptions are bilingual so
// Chinese notes match as well as English ones.

export interface EmojiCandidate { emoji: string; desc: string }

// "emoji english keywords 中文关键词" per line.
const RAW = `
🚀 rocket launch growth startup 发布 上线 增长 创业
📄 page document note 文档 页面 笔记
📝 memo writing draft 备忘 写作 草稿
💡 idea lightbulb insight 想法 灵感 洞察
🎯 target goal focus 目标 专注 瞄准
📚 books reading library 书 阅读 书库
🧪 experiment test lab 实验 测试
🔬 microscope science research 科学 研究
🎨 art design paint 设计 绘画 美术
🌱 seedling growth start 成长 开始 萌芽
🌳 tree nature forest 树 自然 森林
🔥 fire hot trending 火 热门
⭐ star favorite 星 收藏 重要
🌟 glowing star highlight 闪耀 精华
✨ sparkles magic new 魔法 新功能
🧭 compass direction guide 方向 指南
🗂️ files folders archive 文件夹 归档
✏️ pencil edit write 编辑 写作
🏠 home house 家 主页
💼 briefcase work business 工作 业务
❤️ heart love 心 爱
💙 blue heart calm trust 蓝心 信任
💚 green heart health nature 健康
🧡 orange heart warm 温暖
💜 purple heart creative 紫色 创意
📌 pin fixed important 固定 重要
📍 location pin place 地点 位置
📅 calendar schedule date 日历 日程
✅ check done complete 完成 对勾
☑️ checkbox task done 任务 完成
⚠️ warning caution 警告 注意
💰 money bag finance 钱 财务
💵 dollar money cash 美元 现金
📈 chart growth stocks 增长 股票
📉 chart decline loss 下跌 亏损
📊 bar chart data stats 数据 统计
🤖 robot ai automation 机器人 人工智能
🧠 brain mind thinking 脑 思考
🌅 sunrise morning dawn 日出 早晨
🌇 sunset city dusk 日落 城市
🌙 moon night sleep 月亮 夜晚 睡眠
☀️ sun sunny day 太阳 晴天
🍀 clover luck fortune 幸运
🎮 game gaming play 游戏
🎵 music note song 音乐 歌曲
🎧 headphones audio listen 耳机 音频
✈️ airplane travel flight 飞机 旅行
🚗 car drive road 汽车 驾驶
🚲 bicycle bike cycling 自行车 骑行
🏋️ gym fitness workout 健身 运动
🏃 running exercise run 跑步 锻炼
🧘 yoga meditation calm 瑜伽 冥想
🍎 apple fruit health 苹果 水果
🍜 noodles food ramen 面条 食物
☕ coffee cafe drink 咖啡
🍵 tea drink calm 茶
🍺 beer drink party 啤酒 聚会
🎂 birthday cake celebrate 生日 蛋糕
🎉 party celebrate confetti 庆祝 派对
🎁 gift present surprise 礼物
🏆 trophy award win 奖杯 获奖
🥇 gold medal first 金牌 第一
🎓 graduation education study 毕业 教育
🏫 school education 学校
👨‍💻 developer coding programmer 程序员 开发
💻 laptop computer code 电脑 代码
🖥️ desktop computer monitor 台式机
⌨️ keyboard typing coding 键盘
🐛 bug debug error 虫子 调试 错误
🛠️ tools fix build 工具 维修 构建
⚙️ gear settings config 设置 配置
🔧 wrench fix repair 扳手 修复
🔨 hammer build construct 锤子 建造
🧰 toolbox tools 工具箱
📦 package box delivery 包裹 快递
🚚 truck delivery shipping 货车 物流
🏭 factory industry manufacture 工厂 制造
🏢 office building company 办公楼 公司
🏦 bank finance money 银行 金融
🏥 hospital medical health 医院 医疗
💊 medicine pill health 药 健康
🩺 stethoscope doctor health 医生
🧬 dna genetics biology 基因 生物
⚗️ alembic chemistry experiment 化学
🔭 telescope astronomy space 望远镜 天文
🪐 planet space saturn 行星 太空
🌍 earth globe world 地球 世界
🗺️ map travel geography 地图
🧳 luggage travel trip 行李 旅行
🏖️ beach vacation sea 海滩 度假
🏔️ mountain snow peak 山 雪山
🌊 wave ocean sea 海浪 海洋
🌧️ rain weather cloudy 雨 天气
❄️ snowflake winter cold 雪 冬天
🍂 fallen leaves autumn 秋天 落叶
🌸 cherry blossom spring 樱花 春天
🌻 sunflower summer flower 向日葵
🌹 rose flower love 玫瑰
🌿 herb leaf nature 草本 叶子
🐱 cat pet kitten 猫 宠物
🐶 dog pet puppy 狗
🐦 bird nature fly 鸟
🦋 butterfly nature beauty 蝴蝶
🐝 bee honey nature 蜜蜂
🦉 owl wisdom night 猫头鹰 智慧
🦊 fox clever animal 狐狸
🐼 panda china cute 熊猫
🐉 dragon myth power 龙
🦄 unicorn magic fantasy 独角兽
👥 people team group 团队 人群
👤 person user profile 个人 用户
🤝 handshake deal partner 握手 合作
💬 speech chat talk 聊天 对话
📣 megaphone announce broadcast 宣布 广播
📢 loudspeaker announce 喇叭 通知
🔔 bell notification reminder 铃铛 提醒
⏰ alarm clock time deadline 闹钟 时间
⏳ hourglass waiting time 沙漏 等待
🔍 magnifier search find 搜索 查找
🧩 puzzle piece problem 拼图 问题
♟️ chess strategy game 象棋 策略
🎲 dice random chance 骰子 随机
🃏 joker card game 扑克
🎭 theater masks drama 戏剧 面具
🎬 clapper film movie 电影 拍摄
📷 camera photo photography 相机 摄影
🖼️ picture frame image 图片 画框
🎤 microphone sing speak 麦克风 演讲
🎸 guitar music rock 吉他
🎹 piano music keys 钢琴
🥁 drum music beat 鼓
📺 television tv show 电视
📻 radio broadcast audio 收音机
📰 newspaper news press 新闻 报纸
📮 postbox mail letter 邮箱 信件
✉️ envelope mail email 信封 邮件
📞 telephone call phone 电话
📱 mobile phone smartphone 手机
🔋 battery power energy 电池 电量
💡 bulb idea already 想法
🔌 plug power electric 插头 电源
💎 gem diamond value 宝石 钻石 价值
👑 crown king royal 王冠 国王
🔑 key access unlock 钥匙 解锁
🔐 lock secure key 安全 锁
🔒 locked private secure 锁定 私密
🛡️ shield security protect 盾牌 安全
⚔️ swords battle conflict 剑 战斗
🏹 bow arrow archery 弓箭
🧲 magnet attract 磁铁 吸引
🧭 compass already 指南针
⚖️ scales balance justice 天平 公平
🧾 receipt invoice bill 收据 发票
💳 credit card payment 信用卡 支付
🏷️ label tag price 标签 价格
🔖 bookmark save mark 书签 收藏
📎 paperclip attach 回形针 附件
✂️ scissors cut edit 剪刀 裁剪
📐 ruler triangle measure 尺子 测量
📏 straight ruler measure 直尺
🧮 abacus calculate math 算盘 计算
🔢 numbers digits math 数字
➕ plus add math 加号
♾️ infinity endless 无限
🌐 globe network internet 网络 互联网
🕸️ spider web network 蛛网
☁️ cloud weather sky 云
⛈️ thunder storm weather 雷雨
🌈 rainbow color hope 彩虹
🌋 volcano eruption mountain 火山
🏝️ island beach tropical 岛屿
🏜️ desert sand dry 沙漠
🌃 night city stars 夜晚 城市
🌆 city dusk skyline 城市 黄昏
🏙️ city buildings urban 城市 建筑
🌉 bridge night river 桥
⛺ tent camping outdoor 帐篷 露营
🕯️ candle light calm 蜡烛
🧨 firecracker celebrate 鞭炮
🎈 balloon party birthday 气球
🎀 ribbon bow decoration 丝带
🪴 potted plant home 盆栽
🌵 cactus desert plant 仙人掌
🍄 mushroom nature forest 蘑菇
🌰 chestnut autumn nut 栗子
🍇 grapes fruit vine 葡萄
🍓 strawberry fruit sweet 草莓
🍑 peach fruit sweet 桃子
🥑 avocado food healthy 牛油果
🥕 carrot vegetable healthy 胡萝卜
🍞 bread food bakery 面包
🧀 cheese food dairy 奶酪
🍔 burger fast food 汉堡
🍕 pizza food italian 披萨
🍣 sushi japanese food 寿司
🍰 cake dessert sweet 蛋糕 甜点
🍫 chocolate sweet cocoa 巧克力
🍬 candy sweet sugar 糖果
🥤 soda drink cup 饮料
🍷 wine glass drink 红酒
🍸 cocktail drink bar 鸡尾酒
⚽ soccer football sport 足球
🏀 basketball sport ball 篮球
🎾 tennis sport ball 网球
🏸 badminton sport 羽毛球
🏓 ping pong table tennis 乒乓球
⛳ golf flag sport 高尔夫
🏊 swimming pool sport 游泳
🚴 cycling bike sport 骑行
🧗 climbing rock sport 攀岩
🎯 target already 目标
🎣 fishing rod catch 钓鱼
🎨 palette already 设计
🧵 thread sewing craft 线 缝纫
🧶 yarn knitting craft 毛线 编织
🪡 needle sewing stitch 针 缝纫
👕 shirt clothes fashion 衣服
👗 dress fashion clothes 裙子
👟 shoe sneaker run 鞋 运动鞋
🎒 backpack school travel 背包
🕶️ sunglasses cool style 墨镜
⌚ watch time wrist 手表
💍 ring jewelry wedding 戒指
🚀 rocket already 火箭
🛸 ufo alien space 飞碟 外星
🚁 helicopter fly 直升机
⛵ sailboat sea wind 帆船
🚢 ship sea travel 船
🚂 train railway travel 火车
🚇 metro subway city 地铁
🚌 bus transport city 公交车
🛵 scooter motorbike ride 电动车
🏍️ motorcycle bike ride 摩托车
🗼 tower landmark city 塔 地标
🗽 statue liberty landmark 自由女神
⛩️ shrine torii japan 神社
🕌 mosque religion building 清真寺
⛪ church religion building 教堂
🏛️ classical building museum 博物馆 建筑
🎡 ferris wheel fair park 摩天轮
🎢 roller coaster park 过山车
🎠 carousel merry park 旋转木马
🤔 thinking face ponder 思考 疑问
😀 grinning happy face 开心 笑脸
😢 crying sad tear 伤心 哭
🥰 smiling hearts affection 喜欢 幸福
🗄️ file cabinet database archive 数据库 档案
💾 floppy disk save data 保存 数据
🔗 link chain connection 链接 关联
🛒 shopping cart buy 购物 购买
💤 sleep zzz rest 睡眠 休息
🔄 cycle repeat process 循环 流程
🚧 construction work in progress 施工 进行中
💭 thought bubble idea 想法 思考
📔 notebook diary journal 笔记本 日记
🧑‍💻 technologist developer neutral 开发者 程序员
`;

export const EMOJI_CANDIDATES: EmojiCandidate[] = (() => {
	const seen = new Set<string>();
	const out: EmojiCandidate[] = [];
	for (const line of RAW.trim().split('\n')) {
		const trimmed = line.trim();
		if (!trimmed) continue;
		const space = trimmed.indexOf(' ');
		const emoji = trimmed.slice(0, space);
		const desc = trimmed.slice(space + 1).replace(/\balready\b/g, '').trim();
		if (seen.has(emoji)) {
			const existing = out.find((c) => c.emoji === emoji);
			if (existing && !existing.desc.includes(desc)) {
				existing.desc = `${existing.desc} ${desc}`;
			}
			continue;
		}
		seen.add(emoji);
		out.push({ emoji, desc });
	}
	return out;
})();

export type AutoEmojiProtocol = 'systemone' | 'openai';
export type AutoEmojiScope = 'title' | 'standard' | 'full';

export interface NoteContext {
	title: string;
	frontmatter?: Record<string, unknown>;
	headings?: string[];
	body?: string;
}

// Sensitive-looking property names are never sent. Matching works
// on word tokens: the name is split on separators and camelCase
// boundaries first, so myPassword / authToken / clientSecret /
// secretKey hit just like my_password does, while author (one
// token, not "auth") stays.
const SENSITIVE_TOKENS = new Set([
	'secret', 'token', 'password', 'passwd', 'pwd', 'passphrase',
	'credential', 'credentials', 'auth', 'authentication',
	'authorization', 'session', 'cookie', 'bearer', 'encryption',
]);
// Concatenated spellings with no separator or camel hump to split
// on (apikey, clientsecret, mysecret, …). Suffix matching catches
// those without also swallowing secretary or tokenizer.
const SENSITIVE_JOINED_EXACT = new Set([
	'sessionid', 'sessionkey', 'authkey', 'encryptionkey',
]);
const SENSITIVE_JOINED_PREFIX = [
	'apikey', 'accesskey', 'privatekey', 'secretkey', 'authtoken',
	'accesstoken', 'refreshtoken', 'clientsecret', 'password',
	'passphrase', 'credential', 'credentials',
];
const SENSITIVE_JOINED_SUFFIX = [
	'secret', 'token', 'password', 'passwd', 'passphrase',
	'credential', 'credentials', 'apikey', 'accesskey',
	'privatekey', 'secretkey',
];
const SENSITIVE_CHINESE = /密码|密钥|身份证|银行卡|私钥|令牌|凭据/;

export function isSensitiveKey(key: string): boolean {
	if (SENSITIVE_CHINESE.test(key)) return true;
	const tokens = key
		.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
		.replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter(Boolean);
	if (tokens.some((token) => SENSITIVE_TOKENS.has(token))) {
		return true;
	}
	// api/access/private + key, in any separator style.
	for (let i = 0; i + 1 < tokens.length; i++) {
		const head = tokens[i] ?? '';
		if (tokens[i + 1] === 'key'
			&& ['api', 'access', 'private'].includes(head)) {
			return true;
		}
	}
	const joined = tokens.join('');
	return SENSITIVE_JOINED_EXACT.has(joined)
		|| SENSITIVE_JOINED_PREFIX.some((word) => joined.startsWith(word))
		|| SENSITIVE_JOINED_SUFFIX.some((word) => joined.endsWith(word));
}

/** Deep-copy a property value with sensitive keys dropped at
 * every depth, so {a: {b: {api_key: …}}} cannot leak through
 * nesting or arrays. Cycles and absurd depth are cut off. */
function sanitizeValue(
	value: unknown, depth: number, seen: Set<object>,
): unknown {
	if (value === null || typeof value !== 'object') return value;
	if (depth > 20 || seen.has(value)) return null;
	seen.add(value);
	try {
		if (Array.isArray(value)) {
			return value.map((v) => sanitizeValue(v, depth + 1, seen));
		}
		const kept: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(
			value as Record<string, unknown>)) {
			if (!isSensitiveKey(k)) {
				kept[k] = sanitizeValue(v, depth + 1, seen);
			}
		}
		return kept;
	} finally {
		seen.delete(value);
	}
}

function stringifyValue(value: unknown): string {
	if (typeof value === 'string') return value;
	if (typeof value === 'number' || typeof value === 'boolean') {
		return String(value);
	}
	if (Array.isArray(value)) {
		return value.map((v) => stringifyValue(v)).join(', ');
	}
	if (value && typeof value === 'object') {
		return JSON.stringify(sanitizeValue(value, 0, new Set()));
	}
	return '';
}
const ICON_COVER_KEYS = new Set([
	'icon', 'pageicon', 'emoji', 'cover', 'banner',
	'coverimage', 'bannerimage',
]);

/** Build the text/JSON state sent to the model, per scope. */
export function buildNoteState(
	note: NoteContext, scope: AutoEmojiScope,
): Record<string, string> {
	const state: Record<string, string> = { title: note.title };
	const fm = note.frontmatter ?? {};
	const props: string[] = [];
	for (const [key, value] of Object.entries(fm)) {
		if (isSensitiveKey(key)) continue;
		if (ICON_COVER_KEYS.has(key.toLowerCase())) continue;
		if (value === null || value === undefined || value === '') continue;
		const text = Array.isArray(value)
			? value.map((v: unknown) => stringifyValue(v)).join(', ')
			: stringifyValue(value);
		props.push(`${key}: ${text.slice(0, 200)}`);
	}
	if (props.length) {
		state.properties = props.slice(0, 30).join('\n').slice(0, 2000);
	}
	if (scope === 'title') return state;
	if (note.headings?.length) {
		state.outline = note.headings.slice(0, 40).join('\n');
	}
	const body = (note.body ?? '')
		.replace(/^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n?/, '')
		.trim();
	if (body) {
		state.body = body.slice(0, scope === 'full' ? 8000 : 800);
	}
	return state;
}

export function endpointFor(
	baseUrl: string, protocol: AutoEmojiProtocol,
): string | null {
	const base = baseUrl.trim().replace(/\/+$/, '');
	if (!/^https?:\/\//i.test(base)) return null;
	let parsed: URL;
	try {
		parsed = new URL(base);
	} catch {
		return null;
	}
	if (parsed.search || parsed.username || parsed.password) return null;
	// Plain http would send the key and note in clear text;
	// only local model servers may use it.
	const local = ['localhost', '127.0.0.1', '::1']
		.includes(parsed.hostname);
	if (parsed.protocol === 'http:' && !local) return null;
	if (protocol === 'systemone') {
		if (/\/systemone$/i.test(base)) return base;
		if (/\/v1$/i.test(base)) return `${base}/systemone`;
		return `${base}/v1/systemone`;
	}
	if (/\/chat\/completions$/i.test(base)) return base;
	if (/\/v1$/i.test(base)) return `${base}/chat/completions`;
	return `${base}/v1/chat/completions`;
}

const INSTRUCTIONS = 'Pick the single best page icon emoji for this note. '
	+ 'Match the note topic, not its mood alone. '
	+ 'Prefer a specific emoji over a generic one.';

export function buildSystemOneBody(
	state: Record<string, string>, model: string,
): Record<string, unknown> {
	const criteria: Record<string, string> = {};
	for (const c of EMOJI_CANDIDATES) criteria[c.emoji] = c.desc;
	return {
		model,
		state,
		questions: {
			emoji: {
				type: 'choice',
				instructions: INSTRUCTIONS,
				criteria,
			},
		},
	};
}

export function buildOpenAiBody(
	state: Record<string, string>, model: string,
): Record<string, unknown> {
	const list = EMOJI_CANDIDATES
		.map((c) => `${c.emoji} ${c.desc}`).join('\n');
	return {
		model,
		temperature: 0.2,
		messages: [
			{
				role: 'system',
				content: `${INSTRUCTIONS} Reply with exactly 5 emoji `
					+ 'from the candidate list, best first, space '
					+ 'separated, nothing else.',
			},
			{
				role: 'user',
				content: `Note:\n${JSON.stringify(state)}\n\n`
					+ `Candidates:\n${list}`,
			},
		],
	};
}

export interface EmojiPick { emoji: string; score?: number }

const CANDIDATE_SET = new Set(EMOJI_CANDIDATES.map((c) => c.emoji));
// Models often return the bare form without U+FE0F (🗂 not 🗂️).
const BARE_TO_CANDIDATE = new Map(
	EMOJI_CANDIDATES.map((c) => [c.emoji.replace(/\uFE0F/g, ''), c.emoji]),
);
function normalizeEmoji(emoji: string): string {
	return CANDIDATE_SET.has(emoji)
		? emoji : BARE_TO_CANDIDATE.get(emoji) ?? emoji;
}

function rankPicks(picks: EmojiPick[]): EmojiPick[] {
	const seen = new Set<string>();
	const out: EmojiPick[] = [];
	for (const raw of picks) {
		const pick = { ...raw, emoji: normalizeEmoji(raw.emoji) };
		if (!CANDIDATE_SET.has(pick.emoji) || seen.has(pick.emoji)) continue;
		seen.add(pick.emoji);
		out.push(pick);
		if (out.length >= 15) break;
	}
	return out;
}

/** Tolerant parse of a System One response (several shapes seen). */
export function parseSystemOneResponse(json: unknown): EmojiPick[] {
	const root = json as Record<string, unknown> | null;
	if (!root || typeof root !== 'object') return [];
	const answers = (root.answers ?? root) as Record<string, unknown>;
	const answer = (answers.emoji ?? answers) as Record<string, unknown>;
	if (!answer || typeof answer !== 'object') return [];
	const probs = (answer.probabilities ?? answer.scores
		?? answer.distribution) as Record<string, unknown> | undefined;
	const picks: EmojiPick[] = [];
	if (probs && typeof probs === 'object') {
		for (const [emoji, value] of Object.entries(probs)) {
			if (typeof value === 'number') picks.push({ emoji, score: value });
		}
		picks.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
	}
	const choice = answer.choice ?? answer.value ?? answer.answer;
	if (typeof choice === 'string'
		&& !picks.some((p) => p.emoji === choice)) {
		picks.unshift({ emoji: choice });
	}
	return rankPicks(picks);
}

/** Parse an OpenAI-compatible chat response. */
export function parseOpenAiResponse(json: unknown): EmojiPick[] {
	const root = json as {
		choices?: { message?: { content?: string } }[];
	} | null;
	const content = root?.choices?.[0]?.message?.content ?? '';
	if (!content) return [];
	const picks: EmojiPick[] = [];
	// Longest candidates first so ZWJ sequences win over parts.
	const sorted = [...EMOJI_CANDIDATES]
		.sort((a, b) => b.emoji.length - a.emoji.length);
	const found: { emoji: string; at: number }[] = [];
	for (const c of sorted) {
		let at = content.indexOf(c.emoji);
		if (at < 0) at = content.indexOf(c.emoji.replace(/\uFE0F/g, ''));
		if (at >= 0) found.push({ emoji: c.emoji, at });
	}
	found.sort((a, b) => a.at - b.at);
	for (const f of found) picks.push({ emoji: f.emoji });
	return rankPicks(picks);
}

export type AutoEmojiErrorKind =
	| 'unconfigured' | 'no-key' | 'auth' | 'rate-limit'
	| 'timeout' | 'http' | 'empty';

export function classifyHttpStatus(status: number): AutoEmojiErrorKind {
	if (status === 401 || status === 403) return 'auth';
	if (status === 429) return 'rate-limit';
	return 'http';
}
